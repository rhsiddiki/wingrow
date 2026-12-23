'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import type { AuthUser } from '@/lib/auth';
import type { WorkOrder } from '@/lib/db';
import { formatUtcMinus5DateTime } from '@/lib/timezone';
import { RD_FINANCIAL_FIELDS, canReviewRdFinancialEdits, type RdFinancialField, type RdFinancialEditRequest } from '@/lib/rdFinancialEditTypes';

interface Props {
  currentUser: AuthUser;
  workOrder?: WorkOrder;
  onUpdate?: () => void;
  initialOpenField?: RdFinancialField | null;
  initialOpenKey?: number;
}

const money = (value: number | null | undefined) => value == null ? 'Not set' : `$${Number(value).toFixed(2)}`;

export default function RdFinancialEditRequests({ currentUser, workOrder, onUpdate, initialOpenField, initialOpenKey }: Props) {
  const [requests, setRequests] = useState<RdFinancialEditRequest[]>([]);
  const [amounts, setAmounts] = useState<{ invoice_amount: number | null; contractor_payment: number | null; client_invoice_amount: number | null } | null>(null);
  const [isClosed, setIsClosed] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [reload, setReload] = useState(0);
  const [showHistory, setShowHistory] = useState(false);
  const [showForm, setShowForm] = useState(false);
  const [field, setField] = useState<RdFinancialField>('contractor_payment');
  const [amount, setAmount] = useState('');
  const [reason, setReason] = useState('');
  const [reviewNotes, setReviewNotes] = useState<Record<number, string>>({});
  const canReview = canReviewRdFinancialEdits(currentUser);
  const canRequest = currentUser.role === 'CRO' && currentUser.department === 'RESIDENTIAL_DEVELOPMENT';
  const woId = workOrder?.id;

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError('');
    const query = new URLSearchParams({ status: woId || showHistory ? 'ALL' : 'PENDING' });
    if (woId) query.set('wo_id', String(woId));
    fetch(`/api/rd/financial-edits?${query}`, { signal: controller.signal })
      .then(async res => {
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Unable to load correction requests.');
        if (!controller.signal.aborted) {
          setRequests(data.requests);
          setAmounts(data.workOrder);
          setIsClosed(Boolean(data.isClosed));
        }
      })
      .catch(err => {
        if (!controller.signal.aborted) setError(err instanceof Error ? err.message : 'Unable to load correction requests.');
      })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [woId, workOrder, showHistory, reload]);

  useEffect(() => {
    if (initialOpenKey && initialOpenField) {
      setField(initialOpenField);
      setAmount('');
      setShowForm(true);
    }
  }, [initialOpenField, initialOpenKey]);

  async function submit(payload: Record<string, unknown>) {
    if (busy) return;
    setBusy(true);
    setError('');
    setMessage('');
    try {
      const res = await fetch('/api/rd/financial-edits', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Unable to save correction request.');
      setMessage(payload.action === 'request' ? 'Request submitted. The amount will change only after approval.'
        : payload.action === 'approve' ? 'Request approved and amount updated. The work order remains closed.'
        : payload.action === 'cancel' ? 'Request withdrawn.' : 'Request rejected. The amount was not changed.');
      setShowForm(false);
      setAmount('');
      setReason('');
      setReload(n => n + 1);
      onUpdate?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save correction request.');
    } finally { setBusy(false); }
  }

  const pendingField = requests.some(r => r.field_name === field && r.status === 'PENDING');
  const pendingCount = requests.filter(r => r.status === 'PENDING').length;

  return (
    <section className="card" style={{ padding: '16px', margin: '16px 0', background: 'var(--bg-secondary)' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px' }}>
        <h3 style={{ margin: 0, fontSize: '16px', color: 'var(--text-primary)' }}>Closed WO Financial Corrections {loading ? '' : `(${pendingCount} pending)`}</h3>
        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
          {!woId && <button type="button" className="btn btn-sm btn-secondary" disabled={busy} onClick={() => setShowHistory(v => !v)}>{showHistory ? 'Pending Only' : 'Include Review History'}</button>}
          <button type="button" className="btn btn-sm btn-secondary" disabled={busy || loading} onClick={() => setReload(n => n + 1)}>Refresh</button>
          {woId && canRequest && isClosed && <button type="button" className="btn btn-sm btn-primary" disabled={busy || loading} onClick={() => setShowForm(v => !v)}>{showForm ? 'Hide Request Form' : 'Request Financial Correction'}</button>}
        </div>
      </div>
      <p style={{ color: 'var(--text-secondary)', fontSize: '13px' }}>CROs can request a specific Invoiced Amount to Client, Contractor Payment, or Approval Amount change. HOD or Manager approval applies the requested amount to the closed work order.</p>
      {message && <p role="status" style={{ color: 'var(--success)' }}>{message}</p>}
      {error && <div role="alert" style={{ color: 'var(--error)', marginBottom: '12px' }}>{error} <button type="button" className="btn btn-sm btn-secondary" disabled={busy || loading} onClick={() => setReload(n => n + 1)}>Reload Requests</button></div>}
      {showForm && woId && canRequest && isClosed && (
        <form onSubmit={e => { e.preventDefault(); void submit({ action: 'request', wo_id: woId, field_name: field, proposed_amount: amount, reason }); }} style={{ marginBottom: '16px' }}>
          <fieldset disabled={busy || loading} style={{ border: '1px solid var(--border-primary)', borderRadius: '8px', padding: '14px' }}>
            <legend>Request a correction</legend>
            <label className="form-label" htmlFor={`financial-field-${woId}`}>Field</label>
            <select id={`financial-field-${woId}`} className="form-input" value={field} onChange={e => { setField(e.target.value as RdFinancialField); setAmount(''); }}>
              {Object.entries(RD_FINANCIAL_FIELDS).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
            </select>
            <p>Current amount: <strong>{money(amounts?.[field])}</strong></p>
            <label className="form-label" htmlFor={`financial-amount-${woId}`}>Requested amount ($)</label>
            <input id={`financial-amount-${woId}`} className="form-input" type="number" min="0" step="0.01" required value={amount} onChange={e => setAmount(e.target.value)} />
            <label className="form-label" htmlFor={`financial-reason-${woId}`} style={{ marginTop: '12px' }}>Reason for the change</label>
            <textarea id={`financial-reason-${woId}`} className="form-input" required maxLength={2000} rows={3} value={reason} onChange={e => setReason(e.target.value)} />
            {pendingField && <p role="status">This field already has a pending request. Wait for review or withdraw your request before submitting another.</p>}
            <button type="submit" className="btn btn-primary" style={{ marginTop: '12px' }} disabled={pendingField || !amount.trim() || !reason.trim()}>{busy ? 'Submitting...' : 'Submit for Approval'}</button>
          </fieldset>
        </form>
      )}
      {loading ? <p role="status">Loading correction requests...</p> : requests.length === 0 ? <p style={{ color: 'var(--text-muted)' }}>No {showHistory || woId ? '' : 'pending '}financial correction requests.</p> : (
        <div style={{ display: 'grid', gap: '12px' }}>
          {requests.map(request => (
            <article key={request.id} style={{ padding: '14px', border: '1px solid var(--border-primary)', borderRadius: '8px', background: 'var(--bg-card)' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: '8px', flexWrap: 'wrap' }}>
                <strong>{!woId && <><Link href={`/work-orders/${request.wo_id}`}>{request.wo_number}</Link> · </>}{RD_FINANCIAL_FIELDS[request.field_name]}</strong>
                <span className={`badge ${request.status === 'PENDING' ? 'badge-warning' : request.status === 'APPROVED' ? 'badge-success' : 'badge-secondary'}`}>{request.status === 'CANCELLED' ? 'WITHDRAWN' : request.status}</span>
              </div>
              {!woId && <p style={{ color: 'var(--text-secondary)', margin: '6px 0' }}>{request.address}</p>}
              <p><strong>{money(request.old_amount)} → {money(request.proposed_amount)}</strong></p>
              <p style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{request.reason}</p>
              <p style={{ fontSize: '12px', color: 'var(--text-secondary)' }}>Requested by {request.requested_by_name} · {formatUtcMinus5DateTime(request.created_at)}</p>
              {request.reviewed_at && <p style={{ fontSize: '12px', color: 'var(--text-secondary)', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{request.status === 'CANCELLED' ? 'Withdrawn' : 'Reviewed'} by {request.reviewed_by_name} · {formatUtcMinus5DateTime(request.reviewed_at)}{request.review_notes ? ` · ${request.review_notes}` : ''}</p>}
              {request.status === 'PENDING' && canReview && (
                <div>
                  <label className="form-label" htmlFor={`financial-review-${woId || 'queue'}-${request.id}`}>Review note (optional)</label>
                  <textarea id={`financial-review-${woId || 'queue'}-${request.id}`} className="form-input" rows={2} maxLength={2000} disabled={busy} value={reviewNotes[request.id] || ''} onChange={e => setReviewNotes(notes => ({ ...notes, [request.id]: e.target.value }))} />
                  <div style={{ display: 'flex', gap: '8px', marginTop: '10px', flexWrap: 'wrap' }}>
                    <button type="button" className="btn btn-primary btn-sm" disabled={busy || loading} onClick={() => void submit({ action: 'approve', request_id: request.id, review_notes: reviewNotes[request.id] })}>Approve &amp; Apply {money(request.proposed_amount)}</button>
                    <button type="button" className="btn btn-danger btn-sm" disabled={busy || loading} onClick={() => void submit({ action: 'reject', request_id: request.id, review_notes: reviewNotes[request.id] })}>Reject</button>
                  </div>
                </div>
              )}
              {request.status === 'PENDING' && canRequest && request.requested_by_id === currentUser.id && <button type="button" className="btn btn-sm btn-secondary" disabled={busy || loading} onClick={() => void submit({ action: 'cancel', request_id: request.id })}>Withdraw Request</button>}
            </article>
          ))}
        </div>
      )}
    </section>
  );
}
