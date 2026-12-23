import type Database from 'better-sqlite3';
import type { AuthUser } from '@/lib/auth';
import { RD_FINANCIAL_FIELDS, canReviewRdFinancialEdits, type RdFinancialField, type RdFinancialEditRequest } from '@/lib/rdFinancialEditTypes';
import { createNotification } from '@/lib/notifications';

export class FinancialEditError extends Error {
  constructor(message: string, public status: number) { super(message); }
}

const CRO_ACCESS = `(wo.assigned_cro_id = @userId
  OR EXISTS (SELECT 1 FROM wo_cro_assignments a WHERE a.wo_id = wo.id AND a.cro_id = @userId)
  OR EXISTS (SELECT 1 FROM llc_cro_assignments a WHERE a.llc_id = wo.llc_id AND a.cro_id = @userId)
  OR EXISTS (SELECT 1 FROM cro_team_members m WHERE m.team_id = wo.assigned_team_id AND m.cro_id = @userId)
  OR EXISTS (SELECT 1 FROM llcs l JOIN cro_team_members m ON m.team_id = l.team_id WHERE l.id = wo.llc_id AND m.cro_id = @userId))`;

function accessScope(user: AuthUser) {
  if (canReviewRdFinancialEdits(user)) return { clause: '1=1', params: {} };
  if (user.role === 'CRO' && user.department === 'RESIDENTIAL_DEVELOPMENT') {
    return { clause: CRO_ACCESS, params: { userId: user.id } };
  }
  throw new FinancialEditError('Only Residential CROs, HODs and Managers can access financial correction requests.', 403);
}

interface FinancialWorkOrder {
  id: number;
  wo_number: string;
  status: string;
  rd_stage: string | null;
  invoice_amount: number | null;
  contractor_payment: number | null;
  client_invoice_amount: number | null;
}

export function getFinancialEditWorkOrder(db: Database.Database, user: AuthUser, woId: number) {
  const scope = accessScope(user);
  const wo = db.prepare(`SELECT wo.id, wo.wo_number, wo.status, wo.rd_stage, wo.invoice_amount, wo.contractor_payment, wo.client_invoice_amount
    FROM work_orders wo WHERE wo.id = @woId AND wo.department = 'RESIDENTIAL_DEVELOPMENT'
    AND ${scope.clause}`).get({ ...scope.params, woId }) as FinancialWorkOrder | undefined;
  if (!wo) throw new FinancialEditError('Work order not found or access denied.', 404);
  return wo;
}

export function isClosedFinancialWorkOrder(wo: { status: string; rd_stage?: string | null }) {
  return ['Closed', 'Paid & Closed'].includes(wo.status) && (!wo.rd_stage || wo.rd_stage === 'Closed');
}

export function listFinancialEdits(db: Database.Database, user: AuthUser, woId?: number, status = 'PENDING') {
  const scope = accessScope(user);
  if (!['PENDING', 'APPROVED', 'REJECTED', 'CANCELLED', 'ALL'].includes(status)) {
    throw new FinancialEditError('Invalid request status.', 400);
  }
  if (woId !== undefined) getFinancialEditWorkOrder(db, user, woId);
  return db.prepare(`SELECT r.*, wo.wo_number, wo.address, u.name AS requested_by_name, reviewer.name AS reviewed_by_name
    FROM rd_financial_edit_requests r
    JOIN work_orders wo ON wo.id = r.wo_id
    JOIN users u ON u.id = r.requested_by_id
    LEFT JOIN users reviewer ON reviewer.id = r.reviewed_by_id
    WHERE wo.department = 'RESIDENTIAL_DEVELOPMENT' AND ${scope.clause}
      AND (@woId IS NULL OR r.wo_id = @woId) AND (@status = 'ALL' OR r.status = @status)
    ORDER BY CASE WHEN r.status = 'PENDING' THEN 0 ELSE 1 END, r.id DESC
  `).all({ ...scope.params, woId: woId ?? null, status }) as RdFinancialEditRequest[];
}

function fieldName(value: unknown): RdFinancialField {
  if (typeof value !== 'string' || !Object.hasOwn(RD_FINANCIAL_FIELDS, value)) {
    throw new FinancialEditError('Choose Invoiced Amount to Client, Contractor Payment, or Approval Amount.', 400);
  }
  return value as RdFinancialField;
}

export function parseFinancialAmount(value: unknown) {
  if ((typeof value !== 'number' && typeof value !== 'string') || !/^\d+(\.\d{1,2})?$/.test(String(value).trim())) {
    throw new FinancialEditError('Enter a non-negative amount with no more than two decimal places.', 400);
  }
  const amount = Number(value);
  if (!Number.isFinite(amount) || !Number.isSafeInteger(Math.round(amount * 100))) {
    throw new FinancialEditError('Amount is outside the supported range.', 400);
  }
  return amount;
}

function note(value: unknown, required = false) {
  if (value !== undefined && value !== null && typeof value !== 'string') throw new FinancialEditError('Notes must be text.', 400);
  const text = typeof value === 'string' ? value.trim() : '';
  if (required && !text) throw new FinancialEditError('A reason for the correction is required.', 400);
  if (text.length > 2000) throw new FinancialEditError('Please limit notes to 2,000 characters.', 400);
  return text;
}

function audit(db: Database.Database, user: AuthUser, wo: FinancialWorkOrder, action: string, details: string) {
  db.prepare('INSERT INTO wo_history (wo_id, user_id, action, old_status, new_status, details) VALUES (?, ?, ?, ?, ?, ?)')
    .run(wo.id, user.id, action, wo.status, wo.status, details);
}

const money = (value: number | null) => value === null ? 'Not set' : `$${value.toFixed(2)}`;

export function requestFinancialEdit(db: Database.Database, user: AuthUser, woId: number, input: { field_name?: unknown; proposed_amount?: unknown; reason?: unknown }) {
  if (user.role !== 'CRO' || user.department !== 'RESIDENTIAL_DEVELOPMENT') throw new FinancialEditError('Only Residential CROs can submit these requests.', 403);
  const field = fieldName(input.field_name);
  const amount = parseFinancialAmount(input.proposed_amount);
  const reason = note(input.reason, true);
  return db.transaction(() => {
    const wo = getFinancialEditWorkOrder(db, user, woId);
    if (!isClosedFinancialWorkOrder(wo)) throw new FinancialEditError('Financial correction requests are only available for closed work orders.', 409);
    if (wo[field] === amount) throw new FinancialEditError('The proposed amount is already the current amount.', 400);
    if (db.prepare("SELECT 1 FROM rd_financial_edit_requests WHERE wo_id = ? AND field_name = ? AND status = 'PENDING'").get(woId, field)) {
      throw new FinancialEditError('This field already has a pending correction request.', 409);
    }
    const result = db.prepare(`INSERT INTO rd_financial_edit_requests (wo_id, field_name, old_amount, proposed_amount, reason, requested_by_id)
      VALUES (?, ?, ?, ?, ?, ?)`).run(woId, field, wo[field], amount, reason, user.id);
    audit(db, user, wo, 'Financial Correction Requested', `Request #${result.lastInsertRowid}: ${RD_FINANCIAL_FIELDS[field]} ${money(wo[field])} → ${money(amount)} requested by ${user.name}. Reason: ${reason}`);
    return Number(result.lastInsertRowid);
  }).immediate();
}

export function reviewFinancialEdit(db: Database.Database, user: AuthUser, requestId: number, action: 'approve' | 'reject' | 'cancel', reviewNotes?: unknown) {
  const notes = note(reviewNotes);
  if (action !== 'cancel' && !canReviewRdFinancialEdits(user)) throw new FinancialEditError('Only Residential HODs and Managers can review these requests.', 403);
  return db.transaction(() => {
    const request = db.prepare('SELECT * FROM rd_financial_edit_requests WHERE id = ?').get(requestId) as RdFinancialEditRequest | undefined;
    if (!request) throw new FinancialEditError('Request not found.', 404);
    const wo = getFinancialEditWorkOrder(db, user, request.wo_id);
    if (action === 'cancel' && (user.role !== 'CRO' || request.requested_by_id !== user.id)) throw new FinancialEditError('Only the requesting CRO can withdraw this request.', 403);
    if (request.status !== 'PENDING') throw new FinancialEditError('This request has already been resolved.', 409);
    if (action === 'approve') {
      if (!isClosedFinancialWorkOrder(wo)) throw new FinancialEditError('The work order is no longer closed. Reject this request and update the active work order instead.', 409);
      const field = fieldName(request.field_name);
      if (wo[field] !== request.old_amount) throw new FinancialEditError('The current amount changed after this request was submitted. Reject or withdraw it and submit a new request.', 409);
      // Column interpolation is restricted to the two server-validated financial fields.
      db.prepare(`UPDATE work_orders SET ${field} = ?, updated_at = datetime('now') WHERE id = ?`).run(request.proposed_amount, wo.id);
    }
    const status = action === 'approve' ? 'APPROVED' : action === 'reject' ? 'REJECTED' : 'CANCELLED';
    db.prepare(`UPDATE rd_financial_edit_requests SET status = ?, reviewed_by_id = ?, review_notes = ?, reviewed_at = datetime('now') WHERE id = ?`)
      .run(status, user.id, notes || null, requestId);
    audit(db, user, wo, `Financial Correction ${status === 'CANCELLED' ? 'Withdrawn' : action === 'approve' ? 'Approved' : 'Rejected'}`,
      `Request #${requestId}: ${RD_FINANCIAL_FIELDS[request.field_name]} ${money(request.old_amount)} → ${money(request.proposed_amount)}. ${status} by ${user.name} (${user.role}). Original reason: ${request.reason}${notes ? ` Review note: ${notes}` : ''}`);
    if (action !== 'cancel' && request.requested_by_id && request.requested_by_id !== user.id) {
      createNotification({
        department: 'RESIDENTIAL_DEVELOPMENT',
        category: 'financial',
        severity: action === 'approve' ? 'success' : 'warning',
        title: `WO #${wo.wo_number} — Financial Correction ${action === 'approve' ? 'Approved' : 'Rejected'}`,
        message: `${user.name} ${action === 'approve' ? 'approved' : 'rejected'} your ${RD_FINANCIAL_FIELDS[request.field_name]} change (${money(request.old_amount)} → ${money(request.proposed_amount)}).${notes ? ` Note: ${notes}` : ''}`,
        link: `/work-orders/${wo.id}`,
        entity_type: 'work_order',
        entity_id: wo.id,
        entity_ref: wo.wo_number,
        actor_id: user.id,
        actor_name: user.name,
        target_roles: '',
        target_user_id: request.requested_by_id,
      });
    }
    return status;
  }).immediate();
}
