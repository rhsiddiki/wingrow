'use client';

import { useState, useEffect } from 'react';
import { useAuth, isAdmin } from '@/contexts/AuthContext';
import { useDepartment, DepartmentInfo } from '@/contexts/DepartmentContext';

type DepartmentUser = {
  id: number;
  name: string;
  email: string;
  role: string;
  department: string;
};

export default function DepartmentsAdminPage() {
  const { user } = useAuth();
  const { departments, setDepartment, refreshDepartments } = useDepartment();
  const [users, setUsers] = useState<DepartmentUser[]>([]);
  const [loading, setLoading] = useState(true);
  const [editingDept, setEditingDept] = useState<DepartmentInfo | null>(null);
  const [editName, setEditName] = useState('');
  const [editShortName, setEditShortName] = useState('');
  const [editDescription, setEditDescription] = useState('');
  const [saving, setSaving] = useState(false);
  const [toast, setToast] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  const fetchUsers = async () => {
    try {
      const res = await fetch('/api/users');
      if (res.ok) {
        const data = await res.json();
        setUsers(data.users || []);
      }
    } catch (e) {
      console.warn('Failed to fetch users:', e);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchUsers();
  }, []);

  const showToast = (type: 'success' | 'error', message: string) => {
    setToast({ type, message });
    setTimeout(() => setToast(null), 3500);
  };

  const handleEdit = (dept: DepartmentInfo) => {
    setEditingDept(dept);
    setEditName(dept.name);
    setEditShortName(dept.short_name);
    setEditDescription(dept.description || '');
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingDept) return;
    setSaving(true);
    try {
      const res = await fetch('/api/departments', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          code: editingDept.code,
          name: editName.trim(),
          short_name: editShortName.trim(),
          description: editDescription.trim(),
        }),
      });

      if (!res.ok) {
        const data = await res.json();
        showToast('error', data.error || 'Failed to update department');
        setSaving(false);
        return;
      }

      showToast('success', `${editName} updated successfully`);
      setEditingDept(null);
      await refreshDepartments();
    } catch {
      showToast('error', 'Network error while saving department');
    } finally {
      setSaving(false);
    }
  };

  const totalUsers = users.length;
  const globalUsers = users.filter(u => !u.department || u.department === 'ALL').length;

  const departmentWorkflows: Record<string, {
    coreFocus: string;
    keyDeliverables: string[];
    upcomingFeatures: string[];
  }> = {
    PRESERVATION: {
      coreFocus: 'Field preservation, photo compliance, rapid turnaround, and bank client SLA tracking.',
      keyDeliverables: [
        'PPW Work Order Processing & Photo Sync',
        'MS Teams Channel Watcher & Client Auto-Creation',
        'RFO (Ready For Office) & RTV (Return To Vendor) Gateways',
        'BDO Allocation & Contractor Invoice Reconciliation'
      ],
      upcomingFeatures: [
        'Automated PPW photo bundle zip generation',
        'Direct V360 portal sync integration'
      ]
    },
    RESIDENTIAL_DEVELOPMENT: {
      coreFocus: 'Ground-up residential builds, major home rehabilitations, multi-unit zoning, and GC subcontracting.',
      keyDeliverables: [
        'Architectural Plans & Municipal Permit Logs',
        '5-Stage Construction Milestone Progression',
        'Framing, MEP Rough-in & Final City Inspections',
        'Subcontractor Trade Crew Scheduling'
      ],
      upcomingFeatures: [
        'Gantt Milestone Schedule Timeline',
        'Subcontractor Draw Request Approval Matrix',
        'Blueprint & Plan Sheet Markups'
      ]
    },
    COMMERCIAL: {
      coreFocus: 'Commercial properties, tenant buildouts, architectural RFPs, AIA progress billing, and compliance.',
      keyDeliverables: [
        'Commercial RFP Estimating & Bidding Tenders',
        'AIA G702 / G703 Application For Payment',
        'Submittal Logs & Trade Contractor Packages',
        'Lien Waiver Compliance & Retainage Escrow'
      ],
      upcomingFeatures: [
        'AIA G702 PDF Pay App Generator',
        'Commercial Subcontractor Tender Portal',
        'Tenant Improvement (TI) Punchlist Auditor'
      ]
    },
    IT_SYSTEMS: {
      coreFocus: 'IT infrastructure, systems administration, internal automations, network services & technical operations.',
      keyDeliverables: [
        'Internal Automations & Integration Pipelines (PPW, Teams, Quo, Gmail)',
        'System Infrastructure & Server Telemetry Monitoring',
        'Identity & Access Management (RBAC & Portal Security)',
        'Technical Support & System Performance Auditing'
      ],
      upcomingFeatures: [
        'Dedicated IT & Systems Custom Operations Dashboard',
        'Real-time Service Health & Latency Telemetry',
        'Automated Database Backup & Restore Tooling'
      ]
    }
  };

  return (
    <div style={{ maxWidth: '1280px', margin: '0 auto', paddingBottom: '40px' }}>
      {toast && (
        <div style={{
          position: 'fixed',
          top: '20px',
          right: '20px',
          zIndex: 9999,
          padding: '12px 20px',
          borderRadius: '8px',
          background: toast.type === 'success' ? '#065f46' : '#991b1b',
          color: '#fff',
          fontWeight: 600,
          boxShadow: '0 8px 20px rgba(0,0,0,0.4)',
        }}>
          {toast.message}
        </div>
      )}

      {/* Header */}
      <div className="page-header" style={{ marginBottom: '24px' }}>
        <div className="page-header-row">
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
              <span style={{ fontSize: '24px' }}>🏛️</span>
              <h2>Departments Management</h2>
            </div>
            <p style={{ marginTop: '4px' }}>
              Segregate operational workflows, team assignments, and business processes across WinGrow divisions
            </p>
          </div>
        </div>
      </div>

      {/* Overview Stat Cards */}
      <div style={{
        display: 'grid',
        gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
        gap: '16px',
        marginBottom: '28px',
      }}>
        <div className="card" style={{ padding: '16px 20px', borderLeft: '4px solid #3b82f6' }}>
          <div style={{ fontSize: '12px', color: 'var(--text-tertiary)', textTransform: 'uppercase', fontWeight: 700 }}>
            Active Divisions
          </div>
          <div style={{ fontSize: '28px', fontWeight: 800, color: 'var(--text-primary)', marginTop: '4px' }}>
            {departments.length}
          </div>
          <div style={{ fontSize: '12px', color: 'var(--text-secondary)', marginTop: '4px' }}>
            Preservation, Residential Dev, Commercial
          </div>
        </div>

        <div className="card" style={{ padding: '16px 20px', borderLeft: '4px solid #10b981' }}>
          <div style={{ fontSize: '12px', color: 'var(--text-tertiary)', textTransform: 'uppercase', fontWeight: 700 }}>
            Total System Staff
          </div>
          <div style={{ fontSize: '28px', fontWeight: 800, color: '#10b981', marginTop: '4px' }}>
            {totalUsers}
          </div>
          <div style={{ fontSize: '12px', color: 'var(--text-secondary)', marginTop: '4px' }}>
            Across all roles and offices
          </div>
        </div>

        <div className="card" style={{ padding: '16px 20px', borderLeft: '4px solid #f59e0b' }}>
          <div style={{ fontSize: '12px', color: 'var(--text-tertiary)', textTransform: 'uppercase', fontWeight: 700 }}>
            Cross-Department Staff
          </div>
          <div style={{ fontSize: '28px', fontWeight: 800, color: '#f59e0b', marginTop: '4px' }}>
            {globalUsers}
          </div>
          <div style={{ fontSize: '12px', color: 'var(--text-secondary)', marginTop: '4px' }}>
            Full access to all 3 departments
          </div>
        </div>

        <div className="card" style={{ padding: '16px 20px', borderLeft: '4px solid #8b5cf6' }}>
          <div style={{ fontSize: '12px', color: 'var(--text-tertiary)', textTransform: 'uppercase', fontWeight: 700 }}>
            Total Work Orders Imported
          </div>
          <div style={{ fontSize: '28px', fontWeight: 800, color: '#a78bfa', marginTop: '4px' }}>
            {departments.reduce((acc, d) => acc + (d.wo_count || 0), 0)}
          </div>
          <div style={{ fontSize: '12px', color: 'var(--text-secondary)', marginTop: '4px' }}>
            Segregated by division database key
          </div>
        </div>
      </div>

      {/* Department Cards Grid */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: '24px' }}>
        {departments.map((dept) => {
          const wf = departmentWorkflows[dept.code] || {
            coreFocus: dept.description || '',
            keyDeliverables: [],
            upcomingFeatures: []
          };
          const assignedUsers = users.filter(u => u.department === dept.code);

          const isSuper = user?.role === 'SUPER_ADMIN';
          const isMyDept = (user?.department || 'PRESERVATION') === dept.code;

          return (
            <div
              key={dept.code}
              className="card"
              style={{
                padding: '24px',
                borderRadius: '12px',
                border: `1px solid ${dept.color}${isMyDept ? '70' : '35'}`,
                background: `linear-gradient(180deg, ${dept.color}${isMyDept ? '14' : '08'} 0%, rgba(20, 24, 39, 0.7) 100%)`,
                position: 'relative',
                overflow: 'hidden',
                boxShadow: isMyDept ? `0 0 20px ${dept.color}18` : undefined,
              }}
            >
              <div style={{
                display: 'flex',
                alignItems: 'flex-start',
                justifyContent: 'space-between',
                flexWrap: 'wrap',
                gap: '16px',
                borderBottom: '1px solid rgba(255, 255, 255, 0.08)',
                paddingBottom: '18px',
                marginBottom: '18px'
              }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
                  <div style={{
                    width: '48px',
                    height: '48px',
                    borderRadius: '12px',
                    background: `${dept.color}25`,
                    border: `1px solid ${dept.color}60`,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    fontSize: '24px',
                  }}>
                    {dept.icon}
                  </div>
                  <div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
                      <h3 style={{ margin: 0, fontSize: '20px', fontWeight: 700, color: 'var(--text-primary)' }}>
                        {dept.name}
                      </h3>
                      <span style={{
                        fontSize: '11px',
                        padding: '2px 8px',
                        borderRadius: '12px',
                        fontWeight: 700,
                        background: `${dept.color}20`,
                        color: dept.color,
                        border: `1px solid ${dept.color}40`,
                      }}>
                        CODE: {dept.code}
                      </span>
                      {isMyDept && (
                        <span style={{
                          fontSize: '11px',
                          padding: '2px 8px',
                          borderRadius: '12px',
                          fontWeight: 700,
                          background: 'rgba(16, 185, 129, 0.2)',
                          color: '#10b981',
                          border: '1px solid rgba(16, 185, 129, 0.4)',
                        }}>
                          YOUR ASSIGNED DIVISION
                        </span>
                      )}
                    </div>
                    <div style={{ fontSize: '13px', color: 'var(--text-tertiary)', marginTop: '4px' }}>
                      {dept.description}
                    </div>

                    {/* Prominent Designated HOD Badge */}
                    <div style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '8px',
                      marginTop: '8px',
                      padding: '4px 10px',
                      background: 'var(--tint-bg)',
                      border: `1px solid ${dept.color}35`,
                      borderRadius: '6px',
                    }}>
                      <span style={{ fontSize: '12px' }}>👑</span>
                      <span style={{ fontSize: '12px', color: 'var(--text-secondary)' }}>Head of Department (HOD):</span>
                      <span style={{ fontSize: '12px', fontWeight: 700, color: 'var(--text-primary)' }}>
                        {dept.hod_name || (
                          dept.code === 'PRESERVATION' ? 'Simon Boliver' :
                          dept.code === 'RESIDENTIAL_DEVELOPMENT' ? 'Rafael Rodrigueze' :
                          dept.code === 'COMMERCIAL' ? 'Don Smith' :
                          dept.code === 'IT_SYSTEMS' ? 'Anik Siddiki' : 'Not Assigned'
                        )}
                      </span>
                      <span style={{
                        fontSize: '11px',
                        color: dept.color,
                        background: `${dept.color}15`,
                        padding: '1px 6px',
                        borderRadius: '4px'
                      }}>
                        {dept.hod_email || (
                          dept.code === 'PRESERVATION' ? 'simon@winbridgebd.com' :
                          dept.code === 'RESIDENTIAL_DEVELOPMENT' ? 'rafael@winbridgebd.com' :
                          dept.code === 'COMMERCIAL' ? 'don@winbridgebd.com' :
                          dept.code === 'IT_SYSTEMS' ? 'anik@winbridgebd.com' : ''
                        )}
                      </span>
                    </div>
                  </div>
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                  {isSuper ? (
                    <button
                      className="btn btn-sm btn-secondary"
                      onClick={() => {
                        setDepartment(dept.code);
                        showToast('success', `Switched active department to ${dept.name}`);
                      }}
                      title="Switch active department in the navigation menu"
                    >
                      🔄 Switch View
                    </button>
                  ) : isMyDept ? (
                    <span style={{
                      fontSize: '12px',
                      fontWeight: 600,
                      color: '#10b981',
                      background: 'rgba(16, 185, 129, 0.15)',
                      border: '1px solid rgba(16, 185, 129, 0.3)',
                      padding: '4px 10px',
                      borderRadius: '6px',
                    }}>
                      ✅ Active Division
                    </span>
                  ) : (
                    <span style={{
                      fontSize: '12px',
                      fontWeight: 500,
                      color: 'var(--text-muted)',
                      background: 'var(--tint-badge-bg)',
                      border: '1px solid var(--tint-border)',
                      padding: '4px 10px',
                      borderRadius: '6px',
                    }}>
                      🔒 Isolated Division
                    </span>
                  )}
                  {(isSuper || isMyDept) && (
                    <button
                      className="btn btn-sm btn-primary"
                      onClick={() => handleEdit(dept)}
                    >
                      ✏️ Edit Details
                    </button>
                  )}
                </div>
              </div>

              {/* Department Statistics & Workflow Grid */}
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: '20px' }}>
                {/* Column 1: Core Operations */}
                <div style={{
                  background: 'var(--tint-bg)',
                  borderRadius: '8px',
                  padding: '16px',
                  border: '1px solid var(--tint-border)'
                }}>
                  <div style={{ fontSize: '12px', fontWeight: 700, textTransform: 'uppercase', color: dept.color, marginBottom: '8px' }}>
                    ⚙️ Operational Focus & Workflow
                  </div>
                  <p style={{ fontSize: '13px', color: 'var(--text-secondary)', marginBottom: '12px', lineHeight: 1.5 }}>
                    {wf.coreFocus}
                  </p>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                    {wf.keyDeliverables.map((item, i) => (
                      <div key={i} style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '12px', color: 'var(--text-primary)' }}>
                        <span style={{ color: dept.color }}>✔</span>
                        <span>{item}</span>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Column 2: Volume & Assigned Team */}
                <div style={{
                  background: 'var(--tint-bg)',
                  borderRadius: '8px',
                  padding: '16px',
                  border: '1px solid var(--tint-border)'
                }}>
                  <div style={{ fontSize: '12px', fontWeight: 700, textTransform: 'uppercase', color: dept.color, marginBottom: '8px' }}>
                    👥 Department Volume & Personnel
                  </div>
                  <div style={{ display: 'flex', gap: '16px', marginBottom: '14px' }}>
                    <div style={{ background: 'var(--tint-card-bg)', padding: '10px 14px', borderRadius: '6px', flex: 1 }}>
                      <span style={{ fontSize: '11px', color: 'var(--text-tertiary)', display: 'block' }}>Dedicated Staff</span>
                      <span style={{ fontSize: '20px', fontWeight: 700, color: 'var(--text-primary)' }}>{assignedUsers.length}</span>
                    </div>
                    <div style={{ background: 'var(--tint-card-bg)', padding: '10px 14px', borderRadius: '6px', flex: 1 }}>
                      <span style={{ fontSize: '11px', color: 'var(--text-tertiary)', display: 'block' }}>Work Orders / Jobs</span>
                      <span style={{ fontSize: '20px', fontWeight: 700, color: 'var(--text-primary)' }}>{dept.wo_count || 0}</span>
                    </div>
                  </div>

                  <div style={{ fontSize: '11px', fontWeight: 600, color: 'var(--text-tertiary)', marginBottom: '6px' }}>
                    Assigned Team Members:
                  </div>
                  {assignedUsers.length > 0 ? (
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', maxHeight: '110px', overflowY: 'auto' }}>
                      {assignedUsers.map(u => (
                        <span
                          key={u.id}
                          style={{
                            fontSize: '11px',
                            background: 'var(--tint-card-bg)',
                            border: '1px solid var(--tint-border)',
                            padding: '3px 8px',
                            borderRadius: '4px',
                            color: 'var(--text-primary)',
                          }}
                        >
                          {u.name} ({u.role})
                        </span>
                      ))}
                    </div>
                  ) : (
                    <div style={{ fontSize: '12px', color: 'var(--text-tertiary)', fontStyle: 'italic' }}>
                      No staff solely assigned to this division yet. Handled by global cross-department personnel.
                    </div>
                  )}
                </div>

                {/* Column 3: Feature Roadmap */}
                <div style={{
                  background: 'var(--tint-bg)',
                  borderRadius: '8px',
                  padding: '16px',
                  border: '1px solid var(--tint-border)'
                }}>
                  <div style={{ fontSize: '12px', fontWeight: 700, textTransform: 'uppercase', color: dept.color, marginBottom: '8px' }}>
                    🚀 Roadmap & Custom Features
                  </div>
                  <div style={{ fontSize: '12px', color: 'var(--text-secondary)', marginBottom: '10px' }}>
                    Specific workflow modules scheduled to be built for {dept.short_name}:
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                    {wf.upcomingFeatures.map((feat, i) => (
                      <div
                        key={i}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: '8px',
                          fontSize: '12px',
                          padding: '6px 10px',
                          background: `${dept.color}10`,
                          border: `1px solid ${dept.color}25`,
                          borderRadius: '6px',
                          color: 'var(--text-primary)'
                        }}
                      >
                        <span style={{ fontSize: '13px' }}>⏳</span>
                        <span>{feat}</span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {/* Edit Department Modal */}
      {editingDept && (
        <div className="modal-overlay" onClick={() => setEditingDept(null)}>
          <div className="modal" style={{ maxWidth: '520px' }} onClick={e => e.stopPropagation()}>
            <div className="modal-header">
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <span style={{ fontSize: '20px' }}>{editingDept.icon}</span>
                <h3 style={{ margin: 0 }}>Edit Division: {editingDept.name}</h3>
              </div>
              <button className="btn btn-ghost btn-icon" onClick={() => setEditingDept(null)}>✕</button>
            </div>
            <form onSubmit={handleSave}>
              <div className="modal-body">
                <div className="form-group">
                  <label className="form-label">Division Full Name *</label>
                  <input
                    type="text"
                    className="form-input"
                    value={editName}
                    onChange={e => setEditName(e.target.value)}
                    required
                  />
                </div>

                <div className="form-group">
                  <label className="form-label">Short Name (for menus & badges) *</label>
                  <input
                    type="text"
                    className="form-input"
                    value={editShortName}
                    onChange={e => setEditShortName(e.target.value)}
                    required
                  />
                </div>

                <div className="form-group">
                  <label className="form-label">Description & Scope</label>
                  <textarea
                    className="form-input"
                    rows={3}
                    value={editDescription}
                    onChange={e => setEditDescription(e.target.value)}
                  />
                </div>
              </div>

              <div className="modal-footer">
                <button type="button" className="btn btn-secondary" onClick={() => setEditingDept(null)}>
                  Cancel
                </button>
                <button type="submit" className="btn btn-primary" disabled={saving}>
                  {saving ? 'Saving...' : 'Save Changes'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
