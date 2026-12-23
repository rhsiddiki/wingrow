'use client';

import { useState, useEffect, FormEvent } from 'react';
import { useAuth, isAdmin, isHod } from '@/contexts/AuthContext';
import { useDepartment } from '@/contexts/DepartmentContext';
import { WORK_ORDER_TYPES } from '@/lib/workOrderTypes';
import { useRouter } from 'next/navigation';
import Link from 'next/link';

type Option = { id: number; name: string; email?: string };

export default function NewWorkOrderPage() {
  const { user } = useAuth();
  const { activeDepartment } = useDepartment();
  const router = useRouter();

  const [clients, setClients] = useState<Option[]>([]);
  const [llcs, setLlcs] = useState<Option[]>([]);
  const [bdos, setBdos] = useState<Option[]>([]);
  const [cros, setCros] = useState<Option[]>([]);

  const [department, setDepartment] = useState<string>(
    activeDepartment === 'RESIDENTIAL_DEVELOPMENT' || user?.department === 'RESIDENTIAL_DEVELOPMENT'
      ? 'RESIDENTIAL_DEVELOPMENT'
      : (activeDepartment || 'PRESERVATION')
  );
  const [woNumber, setWoNumber] = useState('');
  const [address, setAddress] = useState('');
  const [clientId, setClientId] = useState('');
  const [llcId, setLlcId] = useState('');
  const [ppw, setPpw] = useState('');
  const [ppwDate, setPpwDate] = useState('');
  const [rfoDate, setRfoDate] = useState('');
  const [dueDate, setDueDate] = useState('');
  const [priority, setPriority] = useState('Medium');
  const [workType, setWorkType] = useState('Bid Request');
  const [invoiceAmount, setInvoiceAmount] = useState('');
  const [contractorPayment, setContractorPayment] = useState('');
  const [bidCount, setBidCount] = useState('');
  const [bidAmount, setBidAmount] = useState('');
  const [bdoId, setBdoId] = useState('');
  const [croId, setCroId] = useState('');
  const [residentInfo, setResidentInfo] = useState('');
  const [woItemDetails, setWoItemDetails] = useState('');
  const [comment, setComment] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (typeof window !== 'undefined') {
      const urlParams = new URLSearchParams(window.location.search);
      const urlDept = urlParams.get('department');
      if (urlDept) {
        setDepartment(urlDept);
      } else if (user && !isAdmin(user.role) && user.department === 'RESIDENTIAL_DEVELOPMENT') {
        setDepartment('RESIDENTIAL_DEVELOPMENT');
      }
    }
  }, [user]);

  useEffect(() => {
    const fetchDept = department || activeDepartment || 'PRESERVATION';
    const activeSuffix = fetchDept === 'PRESERVATION' ? '&active_only=1' : '';
    Promise.all([
      fetch(`/api/clients?department=${fetchDept}${activeSuffix}`).then(r => r.json()),
      fetch(`/api/llcs?department=${fetchDept}${activeSuffix}`).then(r => r.json()),
      fetch(`/api/users?department=${fetchDept}`).then(r => r.json()),
    ]).then(([clientsData, llcsData, usersData]) => {
      setClients(clientsData.clients || []);
      setLlcs(llcsData.llcs || []);
      const allUsers = usersData.users || [];
      setBdos(allUsers.filter((u: Option & { role: string }) => u.role === 'BDO'));
      setCros(allUsers.filter((u: Option & { role: string }) => u.role === 'CRO'));
    });
  }, [department, activeDepartment]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError('');

    try {
      const res = await fetch('/api/work-orders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          wo_number: woNumber,
          address,
          department,
          client_id: Number(clientId),
          llc_id: llcId ? Number(llcId) : null,
          ppw,
          ppw_date: ppwDate || null,
          rfo_date: rfoDate || null,
          due_date: dueDate || null,
          priority,
          work_type: workType || 'Bid Request',
          approval_amount: invoiceAmount ? parseFloat(invoiceAmount) : null,
          invoice_amount: invoiceAmount ? parseFloat(invoiceAmount) : null,
          client_invoice_amount: null,
          contractor_payment: null,
          bid_count: null,
          bid_amount: null,
          assigned_bdo_id: null,
          assigned_cro_id: croId ? Number(croId) : null,
          ...(department === 'RESIDENTIAL_DEVELOPMENT' ? {
            resident_info: residentInfo.trim() || null,
            wo_item_details: woItemDetails.trim() || null,
          } : {}),
          comment: comment.trim() || undefined,
        }),
      });

      if (!res.ok) {
        const data = await res.json();
        setError(data.error || 'Failed to create work order');
        return;
      }

      const data = await res.json();
      router.push(`/work-orders/${data.id}`);
    } catch {
      setError('Network error');
    } finally {
      setSubmitting(false);
    }
  };

  const isRdUser = user?.department === 'RESIDENTIAL_DEVELOPMENT' || activeDepartment === 'RESIDENTIAL_DEVELOPMENT';
  const canCreateWo = Boolean(user && (isAdmin(user.role) || isRdUser));

  if (!user || !canCreateWo) {
    return (
      <div className="empty-state" style={{ padding: '60px 20px', textAlign: 'center', maxWidth: '500px', margin: '40px auto' }}>
        <div className="icon" style={{ fontSize: '48px', marginBottom: '16px' }}>🔒</div>
        <h3 style={{ fontSize: '20px', fontWeight: 700, marginBottom: '8px' }}>Access Denied</h3>
        <p style={{ color: 'var(--text-muted)', marginBottom: '20px' }}>You do not have permission to create work orders.</p>
        <Link href="/work-orders" className="btn btn-secondary">
          Return to Work Orders
        </Link>
      </div>
    );
  }

  return (
    <>
      <Link href="/work-orders" className="back-link">← Back to Work Orders</Link>

      <div className="page-header">
        <div className="page-header-row">
          <div>
            <h2>Create Work Order</h2>
            <p>Fill in the details to create a new work order</p>
          </div>
          {isHod(user.role) && (
            <Link href="/admin/api-urls" className="btn btn-secondary btn-sm" style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
              <span>🔌</span> View API URLs (HOD)
            </Link>
          )}
        </div>
      </div>

      <div className="card" style={{ maxWidth: '800px' }}>
        {error && (
          <div className="login-error" style={{ marginBottom: 'var(--space-lg)' }}>{error}</div>
        )}

        <form onSubmit={handleSubmit}>
          <div className="form-row">
            <div className="form-group">
              <label className="form-label">WO Number *</label>
              <input type="text" className="form-input" placeholder="WO-2026-XXX" value={woNumber} onChange={e => setWoNumber(e.target.value)} required />
            </div>
            <div className="form-group">
              <label className="form-label">Department *</label>
              <select
                className="form-select"
                value={department}
                disabled={!isAdmin(user.role)}
                onChange={e => {
                  const newDept = e.target.value;
                  setDepartment(newDept);
                  if (newDept !== 'PRESERVATION') {
                    setBdoId('');
                  }
                }}
              >
                {isAdmin(user.role) && <option value="PRESERVATION">🏚️ Preservation</option>}
                <option value="RESIDENTIAL_DEVELOPMENT">🏡 Residential Development (RD)</option>
                {isAdmin(user.role) && <option value="COMMERCIAL">🏢 Commercial</option>}
              </select>
              {!isAdmin(user.role) && (
                <span style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '4px', display: 'block' }}>
                  🏡 RD Team Member: Granted creation access for Residential Development.
                </span>
              )}
            </div>
            <div className="form-group">
              <label className="form-label">Priority</label>
              <select className="form-select" value={priority} onChange={e => setPriority(e.target.value)}>
                <option value="Low">Low</option>
                <option value="Medium">Medium</option>
                <option value="High">High</option>
                <option value="Urgent">Urgent</option>
              </select>
            </div>
          </div>

          <div className="form-group">
            <label className="form-label">Address *</label>
            <input type="text" className="form-input" placeholder="Full street address" value={address} onChange={e => setAddress(e.target.value)} required />
          </div>

          <div className="form-row">
            <div className="form-group">
              <label className="form-label">Client *</label>
              <select className="form-select" value={clientId} onChange={e => setClientId(e.target.value)} required>
                <option value="">Select client...</option>
                {clients.map(c => (
                  <option key={c.id} value={c.id}>{c.name}</option>
                ))}
              </select>
            </div>
            <div className="form-group">
              <label className="form-label">LLC</label>
              <select className="form-select" value={llcId} onChange={e => setLlcId(e.target.value)}>
                <option value="">Select LLC...</option>
                {llcs.map(l => (
                  <option key={l.id} value={l.id}>{l.name}</option>
                ))}
              </select>
            </div>
          </div>

          <div className="form-row">
            <div className="form-group">
              <label className="form-label">Work Type * ({WORK_ORDER_TYPES.length} Available)</label>
              <select className="form-select" value={workType} onChange={e => setWorkType(e.target.value)} required>
                {WORK_ORDER_TYPES.map(type => (
                  <option key={type} value={type}>
                    {type}{['Grass re-cut', 'Initial Grass Cut', 'Snow Removal'].includes(type) ? ' 🌿 (Seasonal)' : ''}
                  </option>
                ))}
              </select>
            </div>
            <div className="form-group">
              <label className="form-label">Approval Amount ($)</label>
              <input
                type="number"
                step="0.01"
                min="0"
                className="form-input"
                placeholder={workType === 'Bid Approval' ? 'e.g. 450.00 (Required for Approval)' : 'e.g. 450.00 (Optional)'}
                value={invoiceAmount}
                onChange={e => setInvoiceAmount(e.target.value)}
              />
              {department === 'RESIDENTIAL_DEVELOPMENT' && (
                <span style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '4px', display: 'block' }}>
                  Invoiced Amount to Client defaults to Approval Amount (can be adjusted if needed).
                </span>
              )}
            </div>
          </div>

          <div className="form-row">
            <div className="form-group">
              <label className="form-label">PPW</label>
              <input type="text" className="form-input" placeholder="PPW reference" value={ppw} onChange={e => setPpw(e.target.value)} />
            </div>
            <div className="form-group">
              <label className="form-label">PPW Created Date</label>
              <input type="date" className="form-input" value={ppwDate} onChange={e => setPpwDate(e.target.value)} />
            </div>
          </div>

          <div className="form-row">
            <div className="form-group">
              <label className="form-label">Initial Client Due Date</label>
              <input type="date" className="form-input" value={dueDate} onChange={e => setDueDate(e.target.value)} />
            </div>
            <div className="form-group">
              <label className="form-label">RFO Date (optional, if already marked RFO)</label>
              <input type="date" className="form-input" value={rfoDate} onChange={e => setRfoDate(e.target.value)} />
            </div>
          </div>

          <div className="divider" />

          <div className="form-row">
            {department === 'PRESERVATION' && (
              <div className="form-group">
                <label className="form-label">Assign BDO</label>
                <div style={{
                  padding: '9px 12px',
                  borderRadius: 'var(--radius-sm)',
                  background: 'var(--bg-tertiary)',
                  border: '1px dashed var(--border-color)',
                  color: 'var(--text-muted)',
                  fontSize: '13px',
                  lineHeight: '1.4'
                }}>
                  🔒 <em>Per Preservation rules, a work order cannot be assigned to a BDO until it is marked RFO by a CRO.</em>
                </div>
              </div>
            )}
            <div className="form-group">
              <label className="form-label">
                {department === 'PRESERVATION' ? 'Assign CRO' : 'Assign Coordinator / Employee'}
              </label>
              <select className="form-select" value={croId} onChange={e => setCroId(e.target.value)}>
                <option value="">
                  Select {department === 'PRESERVATION' ? 'CRO' : 'assigned employee'} (optional)...
                </option>
                {cros
                  .filter((c: any) => !c.department || c.department === 'ALL' || c.department === department)
                  .map(c => (
                    <option key={c.id} value={c.id}>{c.name}</option>
                  ))}
              </select>
            </div>
          </div>

          {department === 'RESIDENTIAL_DEVELOPMENT' && (
            <div style={{
              marginTop: 'var(--space-md)',
              padding: 'var(--space-md)',
              borderRadius: 'var(--radius-md)',
              background: 'var(--bg-tertiary)',
              border: '1px solid var(--border-secondary)',
            }}>
              <div style={{ fontSize: '12px', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.04em', color: 'var(--text-emerald)', marginBottom: 'var(--space-sm)' }}>
                🏡 Residential Details (RD Only)
              </div>
              <div className="form-group">
                <label className="form-label">Resident Info</label>
                <textarea
                  className="form-input"
                  rows={3}
                  placeholder="Resident name, phone, occupancy status, call-ahead notes, gate/lockbox access..."
                  value={residentInfo}
                  onChange={e => setResidentInfo(e.target.value)}
                  style={{ resize: 'vertical' }}
                />
              </div>
              <div className="form-group" style={{ marginBottom: 0 }}>
                <label className="form-label">WO Item Details</label>
                <textarea
                  className="form-input"
                  rows={4}
                  placeholder="Line-item scope of work, materials, quantities, or itemized instructions..."
                  value={woItemDetails}
                  onChange={e => setWoItemDetails(e.target.value)}
                  style={{ resize: 'vertical' }}
                />
              </div>
            </div>
          )}

          <div className="form-group" style={{ marginTop: 'var(--space-md)' }}>
            <label className="form-label">General Comment / Notes (Optional)</label>
            <textarea
              className="form-input"
              rows={3}
              placeholder="Add an initial general comment, gate code, access instructions, or client notes..."
              value={comment}
              onChange={e => setComment(e.target.value)}
              style={{ resize: 'vertical' }}
            />
          </div>

          <div style={{ display: 'flex', gap: 'var(--space-sm)', justifyContent: 'flex-end', marginTop: 'var(--space-lg)' }}>
            <Link href="/work-orders" className="btn btn-secondary">Cancel</Link>
            <button type="submit" className="btn btn-primary" disabled={submitting}>
              {submitting ? 'Creating...' : 'Create Work Order'}
            </button>
          </div>
        </form>
      </div>
    </>
  );
}
