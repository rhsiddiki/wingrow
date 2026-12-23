'use client';

import { useState, useEffect, FormEvent } from 'react';
import { useAuth, isAdmin } from '@/contexts/AuthContext';
import { useTableSort } from '@/lib/tableSort';
import { SortableTh } from '@/components/SortableTh';

type User = {
  id: number;
  name: string;
  email: string;
  role: string;
  department?: string;
  active: number;
  created_at: string;
  llcs?: { id: number; name: string }[];
};

type LLC = {
  id: number;
  name: string;
};

export default function UsersPage() {
  const { user } = useAuth();
  const [users, setUsers] = useState<User[]>([]);
  const [allLlcs, setAllLlcs] = useState<LLC[]>([]);
  const [loading, setLoading] = useState(true);
  const [toast, setToast] = useState<{ type: 'success' | 'error'; message: string } | null>(null);
  const [deptFilter, setDeptFilter] = useState<string>('all');

  const isSuper = user?.role === 'SUPER_ADMIN';
  const userDept = user?.department || 'PRESERVATION';

  const filteredUsers = users.filter(u => {
    // Super admin should not be listed for any other user
    if (!isSuper && u.role === 'SUPER_ADMIN') return false;
    if (deptFilter === 'all') return true;
    if (deptFilter === 'ALL') return (u.department || 'ALL') === 'ALL' || u.role === 'SUPER_ADMIN';
    // Super admin should not be listed for any of the department
    if (u.role === 'SUPER_ADMIN') return false;
    return u.department === deptFilter;
  });

  const {
    sortedItems: sortedUsers,
    sortKey,
    sortDirection,
    handleSort,
  } = useTableSort(filteredUsers, {
    extractors: {
      name: (u) => u.name,
      email: (u) => u.email,
      department: (u) => u.department || 'ALL',
      role: (u) => `${u.role} ${u.llcs?.map(l => l.name).join(' ') || ''}`,
      active: (u) => (u.active ? 1 : 0),
      created_at: (u) => new Date(u.created_at).getTime(),
    },
  });

  // Add User Modal State
  const [showAddModal, setShowAddModal] = useState(false);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showAddPass, setShowAddPass] = useState(false);
  const [role, setRole] = useState(userDept === 'RESIDENTIAL_DEVELOPMENT' || userDept === 'COMMERCIAL' ? 'CRO' : userDept === 'IT_SYSTEMS' ? 'OFFICER' : 'BDO');
  const [addDepartment, setAddDepartment] = useState(isSuper ? 'ALL' : userDept);
  const [addLlcIds, setAddLlcIds] = useState<number[]>([]);
  const [addError, setAddError] = useState('');
  const [addSubmitting, setAddSubmitting] = useState(false);

  // Full Edit User Modal State (for HOD/Manager)
  const [editUser, setEditUser] = useState<User | null>(null);
  const [editName, setEditName] = useState('');
  const [editEmail, setEditEmail] = useState('');
  const [editRole, setEditRole] = useState('BDO');
  const [editDepartment, setEditDepartment] = useState('ALL');
  const [editActive, setEditActive] = useState(true);
  const [editPassword, setEditPassword] = useState('');
  const [showEditPass, setShowEditPass] = useState(false);
  const [editLlcIds, setEditLlcIds] = useState<number[]>([]);
  const [editError, setEditError] = useState('');
  const [editSubmitting, setEditSubmitting] = useState(false);

  // Quick Password Reset Modal
  const [resetUser, setResetUser] = useState<User | null>(null);
  const [newPassword, setNewPassword] = useState('');
  const [showResetPass, setShowResetPass] = useState(false);
  const [resetError, setResetError] = useState('');
  const [resetSubmitting, setResetSubmitting] = useState(false);

  const fetchUsers = async () => {
    const url = isSuper ? '/api/users?department=ALL' : '/api/users';
    const res = await fetch(url);
    const data = await res.json();
    setUsers(data.users || []);
    setLoading(false);
  };

  const fetchLlcs = async () => {
    try {
      const url = isSuper ? '/api/llcs?department=ALL' : '/api/llcs';
      const res = await fetch(url);
      if (res.ok) {
        const data = await res.json();
        setAllLlcs(data.llcs || []);
      }
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    fetchUsers();
    fetchLlcs();
  }, []);

  const showToast = (type: 'success' | 'error', message: string) => {
    setToast({ type, message });
    setTimeout(() => setToast(null), 3000);
  };

  // Open Full Edit Modal
  const handleOpenEdit = (u: User) => {
    setEditUser(u);
    setEditName(u.name);
    setEditEmail(u.email);
    setEditRole(u.role);
    setEditDepartment(u.department || 'ALL');
    setEditActive(u.active === 1);
    setEditPassword('');
    setEditLlcIds((u.llcs || []).map(l => l.id));
    setEditError('');
  };

  // Save Full Edit
  const handleSaveEdit = async (e: FormEvent) => {
    e.preventDefault();
    if (!editUser) return;
    setEditSubmitting(true);
    setEditError('');

    try {
      const payload: Record<string, any> = {
        name: editName.trim(),
        email: editEmail.trim(),
        role: editRole,
        department: editDepartment,
        active: editActive,
      };

      if (editPassword.trim()) {
        payload.password = editPassword.trim();
      }

      if (editRole === 'CRO') {
        payload.llc_ids = editLlcIds;
      }

      const res = await fetch(`/api/users/${editUser.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      if (!res.ok) {
        const d = await res.json();
        setEditError(d.error || 'Failed to update user');
        setEditSubmitting(false);
        return;
      }

      setEditUser(null);
      showToast('success', `User ${editName} updated successfully`);
      fetchUsers();
    } catch {
      setEditError('Network error');
    } finally {
      setEditSubmitting(false);
    }
  };

  // Delete User
  const handleDeleteUser = async (targetUser: User) => {
    if (!window.confirm(`Are you sure you want to permanently delete "${targetUser.name}" (${targetUser.email})? This will remove all their assignments and access.`)) {
      return;
    }

    try {
      const res = await fetch(`/api/users/${targetUser.id}`, {
        method: 'DELETE',
      });

      if (!res.ok) {
        const d = await res.json();
        showToast('error', d.error || 'Failed to delete user');
        return;
      }

      if (editUser && editUser.id === targetUser.id) {
        setEditUser(null);
      }

      showToast('success', `User ${targetUser.name} deleted successfully`);
      fetchUsers();
    } catch {
      showToast('error', 'Network error');
    }
  };

  // Create User
  const handleCreate = async (e: FormEvent) => {
    e.preventDefault();
    setAddSubmitting(true);
    setAddError('');

    try {
      const res = await fetch('/api/users', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: name.trim(),
          email: email.trim(),
          password: password.trim(),
          role,
          department: addDepartment,
        }),
      });

      if (!res.ok) {
        const d = await res.json();
        setAddError(d.error || 'Failed to create user');
        setAddSubmitting(false);
        return;
      }

      const created = await res.json();

      // If created user is a CRO and LLCs were selected, assign them
      if (role === 'CRO' && addLlcIds.length > 0 && created.id) {
        await fetch(`/api/users/${created.id}`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ llc_ids: addLlcIds }),
        });
      }

      setShowAddModal(false);
      setName(''); setEmail(''); setPassword(''); setRole('BDO'); setAddDepartment('ALL'); setAddLlcIds([]);
      showToast('success', 'User created successfully');
      fetchUsers();
    } catch {
      setAddError('Network error');
    } finally {
      setAddSubmitting(false);
    }
  };

  // Quick Password Reset
  const handleResetPassword = async (e: FormEvent) => {
    e.preventDefault();
    if (!resetUser) return;
    setResetSubmitting(true);
    setResetError('');

    try {
      const res = await fetch(`/api/users/${resetUser.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password: newPassword.trim() }),
      });

      if (!res.ok) {
        const d = await res.json();
        setResetError(d.error || 'Failed to update password');
        setResetSubmitting(false);
        return;
      }

      setResetUser(null);
      setNewPassword('');
      showToast('success', `Password updated for ${resetUser.name}`);
      fetchUsers();
    } catch {
      setResetError('Network error');
    } finally {
      setResetSubmitting(false);
    }
  };

  // Quick Activate / Deactivate
  const toggleActive = async (userId: number, currentActive: number) => {
    await fetch(`/api/users/${userId}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ active: currentActive ? false : true }),
    });
    showToast('success', currentActive ? 'User deactivated' : 'User activated');
    fetchUsers();
  };

  const toggleLlcSelection = (llcId: number, isEdit: boolean) => {
    if (isEdit) {
      setEditLlcIds(prev => prev.includes(llcId) ? prev.filter(id => id !== llcId) : [...prev, llcId]);
    } else {
      setAddLlcIds(prev => prev.includes(llcId) ? prev.filter(id => id !== llcId) : [...prev, llcId]);
    }
  };

  if (!user || !isAdmin(user.role)) {
    return <div className="empty-state"><h3>Access Denied</h3></div>;
  }

  const roleLabel: Record<string, string> = {
    SUPER_ADMIN: 'Super Admin',
    HOD: 'Head of Department',
    MANAGER: 'Manager',
    BDO_MANAGER: 'BDO Manager',
    BDO: 'BDO Member',
    CRO: 'CRO Member',
    ACCOUNTS: 'Accounts & Compliance',
    OFFICER: 'IT Officer',
  };

  const roleColors: Record<string, string> = {
    SUPER_ADMIN: '#a855f7',
    HOD: 'var(--accent-primary)',
    MANAGER: 'var(--accent-primary)',
    BDO_MANAGER: 'var(--status-submitted)',
    BDO: 'var(--status-in-progress)',
    CRO: 'var(--status-follow-up)',
    ACCOUNTS: '#10b981',
    OFFICER: '#06b6d4',
  };

  const isHod = isAdmin(user.role);

  return (
    <>
      <div className="page-header">
        <div className="page-header-row">
          <div>
            <h2>User Management</h2>
            <p>Manage system users, roles, department assignments, and entity coverage</p>
          </div>
          <button className="btn btn-primary" onClick={() => setShowAddModal(true)}>+ Add User</button>
        </div>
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
        background: 'var(--bg-secondary)',
        borderRadius: 'var(--radius-md)',
        border: '1px solid var(--border-primary)',
      }}>
        {isSuper ? (
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <span style={{ fontSize: '13px', fontWeight: 600, color: 'var(--text-secondary)' }}>Department Filter:</span>
            <select
              className="form-select"
              value={deptFilter}
              onChange={e => setDeptFilter(e.target.value)}
              style={{ width: 'auto', minWidth: '220px', padding: '6px 10px', fontSize: '13px' }}
            >
              <option value="all">🌐 All Departments ({users.filter(u => isSuper ? true : u.role !== 'SUPER_ADMIN').length})</option>
              <option value="PRESERVATION">🏚️ Preservation ({users.filter(u => u.department === 'PRESERVATION' && u.role !== 'SUPER_ADMIN').length})</option>
              <option value="RESIDENTIAL_DEVELOPMENT">🏡 Residential Dev (RD) ({users.filter(u => u.department === 'RESIDENTIAL_DEVELOPMENT' && u.role !== 'SUPER_ADMIN').length})</option>
              <option value="COMMERCIAL">🏢 Commercial ({users.filter(u => u.department === 'COMMERCIAL' && u.role !== 'SUPER_ADMIN').length})</option>
              <option value="IT_SYSTEMS">💻 IT & Systems ({users.filter(u => u.department === 'IT_SYSTEMS' && u.role !== 'SUPER_ADMIN').length})</option>
              <option value="ALL">🌐 Global / Cross-Dept ({users.filter(u => (u.department || 'ALL') === 'ALL' || u.role === 'SUPER_ADMIN').length})</option>
            </select>
          </div>
        ) : (
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <span style={{ fontSize: '13px', fontWeight: 600, color: 'var(--text-secondary)' }}>Assigned Department:</span>
            <span style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
              padding: '4px 10px',
              borderRadius: '6px',
              fontSize: '13px',
              fontWeight: 600,
              background: userDept === 'RESIDENTIAL_DEVELOPMENT' ? 'rgba(16, 185, 129, 0.15)' :
                          userDept === 'COMMERCIAL' ? 'rgba(139, 92, 246, 0.15)' :
                          userDept === 'IT_SYSTEMS' ? 'rgba(6, 182, 212, 0.15)' : 'rgba(59, 130, 246, 0.15)',
              color: userDept === 'RESIDENTIAL_DEVELOPMENT' ? '#10b981' :
                     userDept === 'COMMERCIAL' ? '#a78bfa' :
                     userDept === 'IT_SYSTEMS' ? '#06b6d4' : '#60a5fa',
              border: '1px solid rgba(255,255,255,0.1)'
            }}>
              <span>{userDept === 'RESIDENTIAL_DEVELOPMENT' ? '🏡 Residential Dev (RD)' : userDept === 'COMMERCIAL' ? '🏢 Commercial' : userDept === 'IT_SYSTEMS' ? '💻 IT & Systems' : '🏚️ Preservation'}</span>
              <span style={{ fontSize: '11px', opacity: 0.8 }}>(🔒 Division Scope)</span>
            </span>
          </div>
        )}

        {isSuper ? (
          <div style={{ display: 'flex', gap: '8px', fontSize: '12px' }}>
            <span className="tag" style={{ background: 'rgba(59, 130, 246, 0.12)', color: '#60a5fa', border: '1px solid rgba(59, 130, 246, 0.25)' }}>
              🏚️ Pres: {users.filter(u => u.department === 'PRESERVATION' && u.role !== 'SUPER_ADMIN').length}
            </span>
            <span className="tag" style={{ background: 'rgba(16, 185, 129, 0.12)', color: '#10b981', border: '1px solid rgba(16, 185, 129, 0.25)' }}>
              🏡 RD: {users.filter(u => u.department === 'RESIDENTIAL_DEVELOPMENT' && u.role !== 'SUPER_ADMIN').length}
            </span>
            <span className="tag" style={{ background: 'rgba(139, 92, 246, 0.12)', color: '#a78bfa', border: '1px solid rgba(139, 92, 246, 0.25)' }}>
              🏢 Comm: {users.filter(u => u.department === 'COMMERCIAL' && u.role !== 'SUPER_ADMIN').length}
            </span>
            <span className="tag" style={{ background: 'rgba(6, 182, 212, 0.12)', color: '#06b6d4', border: '1px solid rgba(6, 182, 212, 0.25)' }}>
              💻 IT: {users.filter(u => u.department === 'IT_SYSTEMS' && u.role !== 'SUPER_ADMIN').length}
            </span>
            <span className="tag" style={{ background: 'rgba(245, 158, 11, 0.12)', color: '#f59e0b', border: '1px solid rgba(245, 158, 11, 0.25)' }}>
              🌐 Global: {users.filter(u => (u.department || 'ALL') === 'ALL' || u.role === 'SUPER_ADMIN').length}
            </span>
          </div>
        ) : (
          <div style={{ fontSize: '12px', color: 'var(--text-muted)' }}>
            Showing {filteredUsers.length} staff members in your division
          </div>
        )}
      </div>

      <div className="table-container">
        {loading ? (
          <div className="loading-spinner"><div className="spinner" /></div>
        ) : (
          <table>
            <thead>
              <tr>
                <SortableTh
                  label="Name"
                  columnKey="name"
                  sortKey={sortKey}
                  sortDirection={sortDirection}
                  onSort={handleSort}
                />
                <SortableTh
                  label="Email"
                  columnKey="email"
                  sortKey={sortKey}
                  sortDirection={sortDirection}
                  onSort={handleSort}
                />
                <SortableTh
                  label="Role & Entity Coverage"
                  columnKey="role"
                  sortKey={sortKey}
                  sortDirection={sortDirection}
                  onSort={handleSort}
                />
                <SortableTh
                  label="Department"
                  columnKey="department"
                  sortKey={sortKey}
                  sortDirection={sortDirection}
                  onSort={handleSort}
                  style={{ width: '180px' }}
                />
                <SortableTh
                  label="Status"
                  columnKey="active"
                  sortKey={sortKey}
                  sortDirection={sortDirection}
                  onSort={handleSort}
                  style={{ width: '110px' }}
                />
                <SortableTh
                  label="Created"
                  columnKey="created_at"
                  sortKey={sortKey}
                  sortDirection={sortDirection}
                  onSort={handleSort}
                  style={{ width: '110px' }}
                />
                <th style={{ width: '220px' }}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {sortedUsers.map(u => (
                <tr key={u.id}>
                  <td style={{ color: 'var(--text-primary)', fontWeight: 600 }}>{u.name}</td>
                  <td>{u.email}</td>
                  <td>
                    <span className="tag" style={{ background: `color-mix(in srgb, ${roleColors[u.role] || 'var(--accent-primary)'} 15%, transparent)`, color: roleColors[u.role] || 'var(--accent-primary)' }}>
                      {roleLabel[u.role] || u.role}
                    </span>
                    {u.role === 'CRO' && (
                      <div style={{ marginTop: '6px', display: 'flex', flexWrap: 'wrap', gap: '4px' }}>
                        {u.llcs && u.llcs.length > 0 ? (
                          u.llcs.map(l => (
                            <span key={l.id} style={{ fontSize: '11px', background: 'var(--bg-tertiary)', border: '1px solid var(--border-secondary)', padding: '2px 6px', borderRadius: '4px', color: 'var(--text-secondary)' }}>
                              🏛️ {l.name}
                            </span>
                          ))
                        ) : (
                          <span style={{ fontSize: '11px', color: 'var(--text-muted)', fontStyle: 'italic' }}>No LLC assigned</span>
                        )}
                      </div>
                    )}
                  </td>
                  <td>
                    <span style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '6px',
                      padding: '3px 8px',
                      borderRadius: '6px',
                      fontSize: '12px',
                      fontWeight: 600,
                      background: u.department === 'RESIDENTIAL_DEVELOPMENT' ? 'rgba(16, 185, 129, 0.15)' :
                                  u.department === 'COMMERCIAL' ? 'rgba(139, 92, 246, 0.15)' :
                                  u.department === 'IT_SYSTEMS' ? 'rgba(6, 182, 212, 0.15)' :
                                  u.department === 'PRESERVATION' ? 'rgba(59, 130, 246, 0.15)' : 'rgba(245, 158, 11, 0.15)',
                      color: u.department === 'RESIDENTIAL_DEVELOPMENT' ? '#10b981' :
                             u.department === 'COMMERCIAL' ? '#a78bfa' :
                             u.department === 'IT_SYSTEMS' ? '#06b6d4' :
                             u.department === 'PRESERVATION' ? '#60a5fa' : '#f59e0b',
                      border: `1px solid ${
                        u.department === 'RESIDENTIAL_DEVELOPMENT' ? 'rgba(16, 185, 129, 0.3)' :
                        u.department === 'COMMERCIAL' ? 'rgba(139, 92, 246, 0.3)' :
                        u.department === 'IT_SYSTEMS' ? 'rgba(6, 182, 212, 0.3)' :
                        u.department === 'PRESERVATION' ? 'rgba(59, 130, 246, 0.3)' : 'rgba(245, 158, 11, 0.3)'
                      }`
                    }}>
                      <span>{
                        u.department === 'RESIDENTIAL_DEVELOPMENT' ? '🏡' :
                        u.department === 'COMMERCIAL' ? '🏢' :
                        u.department === 'IT_SYSTEMS' ? '💻' :
                        u.department === 'PRESERVATION' ? '🏚️' : '🌐'
                      }</span>
                      <span>{
                        u.department === 'RESIDENTIAL_DEVELOPMENT' ? 'Residential Dev' :
                        u.department === 'COMMERCIAL' ? 'Commercial' :
                        u.department === 'IT_SYSTEMS' ? 'IT & Systems' :
                        u.department === 'PRESERVATION' ? 'Preservation' : 'All Departments'
                      }</span>
                    </span>
                  </td>
                  <td>
                    <span className={`status-badge`} data-status={u.active ? 'In Progress' : 'Not in Action'}>
                      {u.active ? 'Active' : 'Inactive'}
                    </span>
                  </td>
                  <td>{new Date(u.created_at).toLocaleDateString()}</td>
                  <td>
                    <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                      {(!isSuper && u.role === 'SUPER_ADMIN') ? (
                        <span style={{ fontSize: '11px', color: 'var(--text-muted)', fontStyle: 'italic' }}>Protected</span>
                      ) : (
                        <>
                          <button
                            className="btn btn-sm btn-primary"
                            onClick={() => handleOpenEdit(u)}
                            title="Modify user in full"
                          >
                            ✏️ Edit
                          </button>
                          <button
                            className="btn btn-sm btn-secondary"
                            onClick={() => {
                              setResetUser(u);
                              setNewPassword('');
                              setResetError('');
                            }}
                            title="Reset password"
                          >
                            🔑 Password
                          </button>
                          <button
                            className={`btn btn-sm ${u.active ? 'btn-danger' : 'btn-success'}`}
                            onClick={() => toggleActive(u.id, u.active)}
                            disabled={u.id === user.id}
                            title={u.active ? 'Deactivate user' : 'Activate user'}
                          >
                            {u.active ? 'Deactivate' : 'Activate'}
                          </button>
                          {isHod && u.role !== 'SUPER_ADMIN' && (
                            <button
                              className="btn btn-sm btn-ghost"
                              style={{ color: 'var(--error)' }}
                              onClick={() => handleDeleteUser(u)}
                              disabled={u.id === user.id}
                              title="Permanently delete user"
                            >
                              🗑️
                            </button>
                          )}
                        </>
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
      {/* FULL USER EDIT MODAL (HOD / Admin full modification) */}
      {/* ========================================================================= */}
      {editUser && (
        <div className="modal-overlay" onClick={() => setEditUser(null)}>
          <div className="modal" style={{ maxWidth: '600px' }} onClick={e => e.stopPropagation()}>
            <div className="modal-header">
              <div>
                <h3 style={{ margin: 0 }}>Modify User: {editUser.name}</h3>
                <span style={{ fontSize: '12px', color: 'var(--text-muted)' }}>Full profile, credentials, and entity management</span>
              </div>
              <button className="btn btn-ghost btn-icon" onClick={() => setEditUser(null)}>✕</button>
            </div>
            <form onSubmit={handleSaveEdit}>
              <div className="modal-body" style={{ maxHeight: '70vh', overflowY: 'auto' }}>
                {editError && <div className="login-error">{editError}</div>}

                <div className="form-group">
                  <label className="form-label">Full Name *</label>
                  <input
                    type="text"
                    className="form-input"
                    value={editName}
                    onChange={e => setEditName(e.target.value)}
                    required
                  />
                </div>

                <div className="form-group">
                  <label className="form-label">Email Address *</label>
                  <input
                    type="email"
                    className="form-input"
                    value={editEmail}
                    onChange={e => setEditEmail(e.target.value)}
                    required
                  />
                </div>

                <div className="form-row">
                  <div className="form-group">
                    <label className="form-label">System Role *</label>
                    <select
                      className="form-select"
                      value={editRole}
                      onChange={e => setEditRole(e.target.value)}
                      disabled={editUser.id === user.id || (!isSuper && (editUser.role === 'SUPER_ADMIN' || editUser.role === 'HOD'))}
                    >
                      {editDepartment === 'IT_SYSTEMS' ? (
                        <>
                          <option value="OFFICER">👮 IT Officer</option>
                          {isSuper && <option value="HOD">Head of Department (HOD)</option>}
                          {isSuper && <option value="SUPER_ADMIN">Super Admin</option>}
                        </>
                      ) : (
                        <>
                          {isSuper && <option value="SUPER_ADMIN">Super Admin</option>}
                          {isSuper && <option value="HOD">Head of Department (HOD)</option>}
                          <option value="MANAGER">Manager</option>
                          {(editDepartment === 'PRESERVATION' || editDepartment === 'ALL') && (
                            <>
                              <option value="BDO_MANAGER">BDO Manager</option>
                              <option value="BDO">BDO Member</option>
                            </>
                          )}
                          <option value="CRO">CRO Member</option>
                          <option value="ACCOUNTS">Accounts & Compliance</option>
                        </>
                      )}
                    </select>
                  </div>

                  <div className="form-group">
                    <label className="form-label">Account Status</label>
                    <div style={{ display: 'flex', alignItems: 'center', height: '42px', gap: '10px' }}>
                      <label style={{ display: 'flex', alignItems: 'center', gap: '8px', cursor: 'pointer', fontSize: '14px', fontWeight: 500 }}>
                        <input
                          type="checkbox"
                          checked={editActive}
                          onChange={e => setEditActive(e.target.checked)}
                          disabled={editUser.id === user.id}
                          style={{ width: '18px', height: '18px', accentColor: 'var(--accent-primary)' }}
                        />
                        {editActive ? '✅ Active User' : '⏸️ Inactive'}
                      </label>
                    </div>
                  </div>
                </div>

                <div className="form-group">
                  <label className="form-label">Department Assignment *</label>
                  {isSuper ? (
                    <select
                      className="form-select"
                      value={editDepartment}
                      onChange={e => {
                        const newDept = e.target.value;
                        setEditDepartment(newDept);
                        if (newDept === 'IT_SYSTEMS') {
                          if (editRole !== 'SUPER_ADMIN' && editRole !== 'HOD') {
                            setEditRole('OFFICER');
                          }
                        } else if ((newDept === 'RESIDENTIAL_DEVELOPMENT' || newDept === 'COMMERCIAL') && (editRole === 'BDO' || editRole === 'BDO_MANAGER' || editRole === 'OFFICER')) {
                          setEditRole('CRO');
                        } else if (editRole === 'OFFICER') {
                          setEditRole('CRO');
                        }
                      }}
                    >
                      <option value="ALL">🌐 All Departments (Global / Cross-Department)</option>
                      <option value="PRESERVATION">🏚️ Preservation</option>
                      <option value="RESIDENTIAL_DEVELOPMENT">🏡 Residential Development (RD)</option>
                      <option value="COMMERCIAL">🏢 Commercial</option>
                      <option value="IT_SYSTEMS">💻 IT & Systems</option>
                    </select>
                  ) : (
                    <input
                      type="text"
                      className="form-input"
                      value={
                        userDept === 'RESIDENTIAL_DEVELOPMENT' ? '🏡 Residential Development (RD)' :
                        userDept === 'COMMERCIAL' ? '🏢 Commercial' :
                        userDept === 'IT_SYSTEMS' ? '💻 IT & Systems' : '🏚️ Preservation'
                      }
                      disabled
                      style={{ opacity: 0.8, cursor: 'not-allowed' }}
                    />
                  )}
                  <span style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '4px', display: 'block' }}>
                    {isSuper
                      ? 'Users assigned to "All Departments" can switch across all 4 department views.'
                      : 'Non-Super-Admins can only manage personnel within their own department.'}
                  </span>
                </div>

                <div className="form-group">
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px' }}>
                    <label className="form-label" style={{ margin: 0 }}>
                      Change Password <span style={{ color: 'var(--text-muted)', fontWeight: 400 }}>(Leave blank to keep unchanged)</span>
                    </label>
                    <button
                      type="button"
                      onClick={() => setShowEditPass(!showEditPass)}
                      style={{ background: 'none', border: 'none', color: 'var(--text-muted)', fontSize: '11px', cursor: 'pointer', padding: 0 }}
                    >
                      {showEditPass ? '🙈 Hide' : '👁️ Show'}
                    </button>
                  </div>
                  <input
                    type={showEditPass ? 'text' : 'password'}
                    className="form-input"
                    placeholder="Enter new password to reset"
                    value={editPassword}
                    onChange={e => setEditPassword(e.target.value)}
                    minLength={4}
                  />
                </div>

                {/* If IT & Systems, show notice that LLCs are not applicable */}
                {editDepartment === 'IT_SYSTEMS' && (
                  <div style={{ marginTop: '16px', padding: '12px 14px', background: 'rgba(6, 182, 212, 0.08)', borderRadius: 'var(--radius-md)', border: '1px solid rgba(6, 182, 212, 0.25)', display: 'flex', alignItems: 'center', gap: '10px' }}>
                    <span style={{ fontSize: '18px' }}>ℹ️</span>
                    <span style={{ fontSize: '12px', color: '#06b6d4', lineHeight: 1.4 }}>
                      IT & Systems officers manage infrastructure, server telemetry, and internal Kanban tasks. LLC entity assignments do not apply.
                    </span>
                  </div>
                )}

                {/* If role is CRO, show LLC Assignment multi-select checkboxes */}
                {editRole === 'CRO' && editDepartment !== 'IT_SYSTEMS' && (
                  <div style={{ marginTop: '16px', padding: '14px', background: 'var(--bg-tertiary)', borderRadius: 'var(--radius-md)', border: '1px solid var(--border-secondary)' }}>
                    <div style={{ fontWeight: 600, color: 'var(--text-primary)', marginBottom: '4px', fontSize: '13px' }}>
                      🏛️ Managed LLC Entities (Multi-select)
                    </div>
                    <p style={{ fontSize: '12px', color: 'var(--text-muted)', marginBottom: '10px' }}>
                      Work orders for these LLC entities will be routed to this CRO&apos;s dashboard.
                    </p>

                    {allLlcs.length === 0 ? (
                      <p style={{ fontSize: '12px', color: 'var(--text-muted)' }}>No LLCs configured yet.</p>
                    ) : (
                      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px', maxHeight: '160px', overflowY: 'auto' }}>
                        {allLlcs.map(llc => {
                          const checked = editLlcIds.includes(llc.id);
                          return (
                            <label
                              key={llc.id}
                              style={{
                                display: 'flex',
                                alignItems: 'center',
                                gap: '8px',
                                padding: '6px 10px',
                                borderRadius: 'var(--radius-sm)',
                                background: checked ? 'var(--accent-primary-light)' : 'var(--bg-primary)',
                                border: checked ? '1px solid var(--accent-primary)' : '1px solid var(--border-secondary)',
                                cursor: 'pointer',
                                fontSize: '12px',
                                fontWeight: checked ? 600 : 400,
                              }}
                            >
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={() => toggleLlcSelection(llc.id, true)}
                                style={{ accentColor: 'var(--accent-primary)' }}
                              />
                              <span className="text-truncate">{llc.name}</span>
                            </label>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}
              </div>
              <div className="modal-footer" style={{ display: 'flex', justifyContent: 'space-between' }}>
                {isHod && editUser.id !== user.id ? (
                  <button
                    type="button"
                    className="btn btn-danger btn-sm"
                    onClick={() => handleDeleteUser(editUser)}
                  >
                    🗑️ Delete User
                  </button>
                ) : <div />}

                <div style={{ display: 'flex', gap: '8px' }}>
                  <button type="button" className="btn btn-secondary" onClick={() => setEditUser(null)}>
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
      {/* ADD USER MODAL */}
      {/* ========================================================================= */}
      {showAddModal && (
        <div className="modal-overlay" onClick={() => setShowAddModal(false)}>
          <div className="modal" style={{ maxWidth: '550px' }} onClick={e => e.stopPropagation()}>
            <div className="modal-header">
              <h3>Add New User</h3>
              <button className="btn btn-ghost btn-icon" onClick={() => setShowAddModal(false)}>✕</button>
            </div>
            <form onSubmit={handleCreate}>
              <div className="modal-body" style={{ maxHeight: '70vh', overflowY: 'auto' }}>
                {addError && <div className="login-error">{addError}</div>}
                <div className="form-group">
                  <label className="form-label">Full Name *</label>
                  <input type="text" className="form-input" value={name} onChange={e => setName(e.target.value)} required />
                </div>
                <div className="form-group">
                  <label className="form-label">Email *</label>
                  <input type="email" className="form-input" value={email} onChange={e => setEmail(e.target.value)} required />
                </div>
                <div className="form-group">
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px' }}>
                    <label className="form-label" style={{ margin: 0 }}>Initial Password *</label>
                    <button
                      type="button"
                      onClick={() => setShowAddPass(!showAddPass)}
                      style={{ background: 'none', border: 'none', color: 'var(--text-muted)', fontSize: '11px', cursor: 'pointer', padding: 0 }}
                    >
                      {showAddPass ? '🙈 Hide' : '👁️ Show'}
                    </button>
                  </div>
                  <input
                    type={showAddPass ? 'text' : 'password'}
                    className="form-input"
                    value={password}
                    onChange={e => setPassword(e.target.value)}
                    required
                    minLength={4}
                    placeholder="Set user password"
                  />
                </div>
                <div className="form-group">
                  <label className="form-label">Role *</label>
                  <select className="form-select" value={role} onChange={e => setRole(e.target.value)}>
                    {addDepartment === 'IT_SYSTEMS' ? (
                      <>
                        <option value="OFFICER">👮 IT Officer</option>
                        {isSuper && <option value="HOD">Head of Department</option>}
                        {isSuper && <option value="SUPER_ADMIN">Super Admin</option>}
                      </>
                    ) : (
                      <>
                        {isSuper && <option value="SUPER_ADMIN">Super Admin</option>}
                        {isSuper && <option value="HOD">Head of Department</option>}
                        <option value="MANAGER">Manager</option>
                        {(addDepartment === 'PRESERVATION' || addDepartment === 'ALL') && (
                          <>
                            <option value="BDO_MANAGER">BDO Manager</option>
                            <option value="BDO">BDO Member</option>
                          </>
                        )}
                        <option value="CRO">CRO Member</option>
                        <option value="ACCOUNTS">Accounts & Compliance</option>
                      </>
                    )}
                  </select>
                </div>
                <div className="form-group">
                  <label className="form-label">Department *</label>
                  {isSuper ? (
                    <select
                      className="form-select"
                      value={addDepartment}
                      onChange={e => {
                        const newDept = e.target.value;
                        setAddDepartment(newDept);
                        if (newDept === 'IT_SYSTEMS') {
                          if (role !== 'SUPER_ADMIN' && role !== 'HOD') {
                            setRole('OFFICER');
                          }
                        } else if ((newDept === 'RESIDENTIAL_DEVELOPMENT' || newDept === 'COMMERCIAL') && (role === 'BDO' || role === 'BDO_MANAGER' || role === 'OFFICER')) {
                          setRole('CRO');
                        } else if (role === 'OFFICER') {
                          setRole('CRO');
                        }
                      }}
                    >
                      <option value="ALL">🌐 All Departments (Global / Cross-Department)</option>
                      <option value="PRESERVATION">🏚️ Preservation</option>
                      <option value="RESIDENTIAL_DEVELOPMENT">🏡 Residential Development (RD)</option>
                      <option value="COMMERCIAL">🏢 Commercial</option>
                      <option value="IT_SYSTEMS">💻 IT & Systems</option>
                    </select>
                  ) : (
                    <input
                      type="text"
                      className="form-input"
                      value={
                        userDept === 'RESIDENTIAL_DEVELOPMENT' ? '🏡 Residential Development (RD)' :
                        userDept === 'COMMERCIAL' ? '🏢 Commercial' :
                        userDept === 'IT_SYSTEMS' ? '💻 IT & Systems' : '🏚️ Preservation'
                      }
                      disabled
                      style={{ opacity: 0.8, cursor: 'not-allowed' }}
                    />
                  )}
                  <span style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '4px', display: 'block' }}>
                    {isSuper
                      ? 'Users assigned to "All Departments" can switch across all 4 department views.'
                      : 'New user will be automatically assigned to your department.'}
                  </span>
                </div>

                {/* If IT & Systems, show notice that LLCs are not applicable */}
                {addDepartment === 'IT_SYSTEMS' && (
                  <div style={{ marginTop: '16px', padding: '12px 14px', background: 'rgba(6, 182, 212, 0.08)', borderRadius: 'var(--radius-md)', border: '1px solid rgba(6, 182, 212, 0.25)', display: 'flex', alignItems: 'center', gap: '10px' }}>
                    <span style={{ fontSize: '18px' }}>ℹ️</span>
                    <span style={{ fontSize: '12px', color: '#06b6d4', lineHeight: 1.4 }}>
                      IT & Systems officers manage infrastructure, server telemetry, and internal Kanban tasks. LLC entity assignments do not apply.
                    </span>
                  </div>
                )}

                {role === 'CRO' && addDepartment !== 'IT_SYSTEMS' && (
                  <div style={{ marginTop: '12px', padding: '12px', background: 'var(--bg-tertiary)', borderRadius: 'var(--radius-md)', border: '1px solid var(--border-secondary)' }}>
                    <div style={{ fontWeight: 600, color: 'var(--text-primary)', marginBottom: '4px', fontSize: '13px' }}>
                      🏛️ Assign Initial LLC Entities (Optional)
                    </div>
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px', maxHeight: '140px', overflowY: 'auto' }}>
                      {allLlcs.map(llc => (
                        <label key={llc.id} style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '12px', cursor: 'pointer' }}>
                          <input
                            type="checkbox"
                            checked={addLlcIds.includes(llc.id)}
                            onChange={() => toggleLlcSelection(llc.id, false)}
                            style={{ accentColor: 'var(--accent-primary)' }}
                          />
                          <span className="text-truncate">{llc.name}</span>
                        </label>
                      ))}
                    </div>
                  </div>
                )}
              </div>
              <div className="modal-footer">
                <button type="button" className="btn btn-secondary" onClick={() => setShowAddModal(false)}>Cancel</button>
                <button type="submit" className="btn btn-primary" disabled={addSubmitting}>
                  {addSubmitting ? 'Creating...' : 'Create User'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* QUICK RESET PASSWORD MODAL */}
      {/* ========================================================================= */}
      {resetUser && (
        <div className="modal-overlay" onClick={() => setResetUser(null)}>
          <div className="modal" onClick={e => e.stopPropagation()}>
            <div className="modal-header">
              <h3>Reset Password</h3>
              <button className="btn btn-ghost btn-icon" onClick={() => setResetUser(null)}>✕</button>
            </div>
            <form onSubmit={handleResetPassword}>
              <div className="modal-body">
                {resetError && <div className="login-error">{resetError}</div>}
                <p style={{ color: 'var(--text-muted)', marginBottom: '16px', fontSize: '13px' }}>
                  Enter a new password for <strong>{resetUser.name}</strong> ({resetUser.email}).
                </p>
                <div className="form-group">
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px' }}>
                    <label className="form-label" style={{ margin: 0 }}>New Password</label>
                    <button
                      type="button"
                      onClick={() => setShowResetPass(!showResetPass)}
                      style={{ background: 'none', border: 'none', color: 'var(--text-muted)', fontSize: '11px', cursor: 'pointer', padding: 0 }}
                    >
                      {showResetPass ? '🙈 Hide' : '👁️ Show'}
                    </button>
                  </div>
                  <input
                    type={showResetPass ? 'text' : 'password'}
                    className="form-input"
                    value={newPassword}
                    onChange={e => setNewPassword(e.target.value)}
                    required
                    placeholder="Enter new password"
                    minLength={4}
                  />
                </div>
              </div>
              <div className="modal-footer">
                <button type="button" className="btn btn-secondary" onClick={() => setResetUser(null)}>Cancel</button>
                <button type="submit" className="btn btn-primary" disabled={resetSubmitting}>
                  {resetSubmitting ? 'Saving...' : 'Update Password'}
                </button>
              </div>
            </form>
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
