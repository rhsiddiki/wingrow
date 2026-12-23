import { NextRequest, NextResponse } from 'next/server';
import { getAuthUser } from '@/lib/auth';
import {
  getDb,
  getCroAssignedLlcIds,
  setPreservationWoContractor,
} from '@/lib/db';
import { insertWoCommentWithPpwSync } from '@/lib/ppwAutomationService';
import { createNotification } from '@/lib/notifications';

type BulkAction = 'assign_contractor' | 'reassign_contractor' | 'cancel';

type TargetContractor = {
  preservation_contractor_id: number | null;
  name: string;
  phone: string | null;
};

type BulkSkippedItem = {
  id: number;
  wo_number: string | null;
  reason: string;
};

type BulkSucceededItem = {
  id: number;
  wo_number: string;
  previous_contractor?: string | null;
  new_contractor?: string | null;
  previous_status?: string | null;
  new_status?: string | null;
};

const VALID_ACTIONS: BulkAction[] = ['assign_contractor', 'reassign_contractor', 'cancel'];
const MAX_BULK_IDS = 500;
const MANAGEMENT_ROLES = new Set(['SUPER_ADMIN', 'HOD', 'MANAGER', 'BDO_MANAGER']);
const TERMINAL_STATUSES = new Set(['Cancelled', 'Paid & Closed', 'Closed']);
const CRO_OFFICE_LOCKED_STATUSES = new Set(['Need to Assign', 'Not in Action', 'In Progress']);

function parseUniquePositiveIds(rawIds: unknown): number[] | null {
  if (!Array.isArray(rawIds) || rawIds.length === 0) return null;
  const unique: number[] = [];
  const seen = new Set<number>();
  for (const val of rawIds) {
    const num = Number(val);
    if (!Number.isSafeInteger(num) || num <= 0) continue;
    if (!seen.has(num)) {
      seen.add(num);
      unique.push(num);
    }
  }
  return unique.length > 0 ? unique : null;
}

export async function POST(request: NextRequest) {
  try {
    const user = await getAuthUser(request);
    if (!user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const roleUpper = (user.role || '').toUpperCase();
    const isManagement = MANAGEMENT_ROLES.has(roleUpper);
    const isCro = roleUpper === 'CRO';
    const isBdo = roleUpper === 'BDO';

    // Strict Preservation department check
    if (roleUpper !== 'SUPER_ADMIN' && roleUpper !== 'ACCOUNTS') {
      const userDept = (user.department || 'PRESERVATION').toUpperCase();
      if (userDept !== 'PRESERVATION') {
        return NextResponse.json(
          { error: 'Forbidden: Bulk actions here are restricted to the Preservation department.' },
          { status: 403 }
        );
      }
    }

    const body = await request.json();
    const action = body?.action as BulkAction;
    if (!VALID_ACTIONS.includes(action)) {
      return NextResponse.json(
        { error: 'Invalid bulk action. Supported actions: assign_contractor, reassign_contractor, cancel.' },
        { status: 400 }
      );
    }

    const woIds = parseUniquePositiveIds(body?.wo_ids);
    if (!woIds) {
      return NextResponse.json(
        { error: 'Please select at least one valid work order.' },
        { status: 400 }
      );
    }
    if (woIds.length > MAX_BULK_IDS) {
      return NextResponse.json(
        { error: `Maximum ${MAX_BULK_IDS} work orders can be processed in a single bulk operation.` },
        { status: 400 }
      );
    }

    const db = getDb();
    const croAllowedLlcIds = isCro ? getCroAssignedLlcIds(user.id) : [];

    const succeeded: BulkSucceededItem[] = [];
    const skipped: BulkSkippedItem[] = [];

    if (action === 'assign_contractor' || action === 'reassign_contractor') {
      if (!isManagement && !isCro) {
        return NextResponse.json(
          { error: 'Forbidden: Only HOD, Managers, BDO Managers, and CROs can assign or reassign contractors.' },
          { status: 403 }
        );
      }

      // Resolve target contractor from saved Preservation crew or custom entry
      let targetContractor: TargetContractor;
      const presIdRaw = body?.preservation_contractor_id;
      const hasPresId = presIdRaw !== undefined && presIdRaw !== null && presIdRaw !== '';

      if (hasPresId) {
        const presId = Number(presIdRaw);
        if (!Number.isSafeInteger(presId) || presId <= 0) {
          return NextResponse.json({ error: 'Invalid contractor selection.' }, { status: 400 });
        }
        const row = db
          .prepare('SELECT id, llc_id, name, phone, department FROM preservation_contractors WHERE id = ?')
          .get(presId) as { id: number; llc_id: number; name: string; phone: string | null; department?: string | null } | undefined;

        if (!row) {
          return NextResponse.json({ error: 'Selected Preservation contractor not found.' }, { status: 404 });
        }
        if (row.department && row.department !== 'PRESERVATION') {
          return NextResponse.json({ error: 'Selected contractor does not belong to Preservation.' }, { status: 400 });
        }
        if (isCro && !croAllowedLlcIds.includes(row.llc_id)) {
          return NextResponse.json(
            { error: 'Forbidden: You can only select contractors bound to your assigned LLCs.' },
            { status: 403 }
          );
        }
        targetContractor = {
          preservation_contractor_id: row.id,
          name: row.name.trim(),
          phone: row.phone ? row.phone.trim() : null,
        };
      } else {
        const customName = typeof body?.contractor_name === 'string' ? body.contractor_name.trim() : '';
        const customPhone = typeof body?.contractor_phone === 'string' ? body.contractor_phone.trim() : null;
        if (!customName) {
          return NextResponse.json(
            { error: 'Please select a contractor or enter a contractor name.' },
            { status: 400 }
          );
        }
        targetContractor = {
          preservation_contractor_id: null,
          name: customName,
          phone: customPhone || null,
        };
      }

      const cleanNotes = typeof body?.notes === 'string' ? body.notes.trim() : '';
      const overwriteExisting = Boolean(body?.overwrite_existing);
      const isReassign = action === 'reassign_contractor';

      for (const woId of woIds) {
        const wo = db
          .prepare(`
            SELECT id, wo_number, status, department, llc_id, assigned_bdo_id, issue_type, vendor_name, vendor_phone
            FROM work_orders
            WHERE id = ?
          `)
          .get(woId) as any;

        if (!wo) {
          skipped.push({ id: woId, wo_number: null, reason: 'Work order not found' });
          continue;
        }
        if (wo.department && wo.department !== 'PRESERVATION') {
          skipped.push({ id: woId, wo_number: wo.wo_number, reason: 'Not a Preservation work order' });
          continue;
        }
        if (TERMINAL_STATUSES.has(wo.status)) {
          skipped.push({ id: woId, wo_number: wo.wo_number, reason: `Work order is ${wo.status}` });
          continue;
        }
        if (isCro) {
          if (!wo.llc_id || !croAllowedLlcIds.includes(wo.llc_id)) {
            skipped.push({ id: woId, wo_number: wo.wo_number, reason: 'Not in your assigned LLCs' });
            continue;
          }
          if (CRO_OFFICE_LOCKED_STATUSES.has(wo.status)) {
            skipped.push({
              id: woId,
              wo_number: wo.wo_number,
              reason: 'Currently in office/BDO workflow (marked RFO)',
            });
            continue;
          }
        }

        const existingRow = db
          .prepare(`SELECT GROUP_CONCAT(name, ', ') as names FROM wo_contractors WHERE wo_id = ?`)
          .get(wo.id) as { names: string | null } | undefined;
        const currentContractor = (existingRow?.names || wo.vendor_name || '').trim() || null;

        if (!isReassign && currentContractor && !overwriteExisting) {
          skipped.push({
            id: woId,
            wo_number: wo.wo_number,
            reason: `Already assigned to "${currentContractor}" (use Reassign Contractor to replace)`,
          });
          continue;
        }

        setPreservationWoContractor(wo.id, {
          preservation_contractor_id: targetContractor.preservation_contractor_id,
          name: targetContractor.name,
          phone: targetContractor.phone,
          notes: cleanNotes || null,
        });

        const historyAction = isReassign ? 'Reassigned Contractor' : 'Assigned Contractor';
        const historyDetails = isReassign
          ? `[Bulk Reassign] Contractor changed from "${currentContractor || 'None'}" to "${targetContractor.name}" by ${user.name}.${cleanNotes ? ` Reason: "${cleanNotes}"` : ''}`
          : `[Bulk Assign] Contractor "${targetContractor.name}"${currentContractor ? ` (replaced "${currentContractor}")` : ''} assigned by ${user.name}.${cleanNotes ? ` Note: "${cleanNotes}"` : ''}`;

        db.prepare(`
          INSERT INTO wo_history (wo_id, user_id, action, old_status, new_status, details)
          VALUES (?, ?, ?, ?, ?, ?)
        `).run(wo.id, user.id, historyAction, wo.status, wo.status, historyDetails);

        if (cleanNotes) {
          insertWoCommentWithPpwSync(db, {
            woId: wo.id,
            userId: user.id,
            comment: `[${isReassign ? 'Contractor Reassigned' : 'Contractor Assigned'} - ${targetContractor.name}]: ${cleanNotes}`,
            type: 'general',
          });
        }

        succeeded.push({
          id: wo.id,
          wo_number: wo.wo_number,
          previous_contractor: currentContractor,
          new_contractor: targetContractor.name,
        });
      }

      const verb = isReassign ? 'reassigned' : 'assigned';
      const summary = `${targetContractor.name} ${verb} to ${succeeded.length} work order${succeeded.length === 1 ? '' : 's'}${skipped.length > 0 ? ` (${skipped.length} skipped)` : ''}.`;

      return NextResponse.json({
        success: true,
        action,
        mode: action,
        succeededCount: succeeded.length,
        skippedCount: skipped.length,
        succeeded,
        skipped,
        message: summary,
      });
    }

    // === ACTION: CANCEL ===
    if (isBdo) {
      return NextResponse.json(
        { error: 'Forbidden: Preservation BDOs cannot cancel or request cancellation of work orders.' },
        { status: 403 }
      );
    }
    if (!isManagement && !isCro) {
      return NextResponse.json(
        { error: 'Forbidden: You do not have permission to cancel work orders.' },
        { status: 403 }
      );
    }

    const cleanReason = typeof body?.reason === 'string' ? body.reason.trim() : '';
    if (!cleanReason) {
      return NextResponse.json(
        { error: 'A cancellation reason is required when cancelling work orders.' },
        { status: 400 }
      );
    }

    for (const woId of woIds) {
      const wo = db
        .prepare(`
          SELECT id, wo_number, status, department, llc_id, assigned_bdo_id, issue_type
          FROM work_orders
          WHERE id = ?
        `)
        .get(woId) as any;

      if (!wo) {
        skipped.push({ id: woId, wo_number: null, reason: 'Work order not found' });
        continue;
      }
      if (wo.department && wo.department !== 'PRESERVATION') {
        skipped.push({ id: woId, wo_number: wo.wo_number, reason: 'Not a Preservation work order' });
        continue;
      }
      if (wo.status === 'Cancelled') {
        skipped.push({ id: woId, wo_number: wo.wo_number, reason: 'Already cancelled' });
        continue;
      }
      if (wo.status === 'Paid & Closed' || wo.status === 'Closed') {
        skipped.push({ id: woId, wo_number: wo.wo_number, reason: `Already ${wo.status}` });
        continue;
      }
      if (isCro && (!wo.llc_id || !croAllowedLlcIds.includes(wo.llc_id))) {
        skipped.push({ id: woId, wo_number: wo.wo_number, reason: 'Not in your assigned LLCs' });
        continue;
      }

      if (isManagement) {
        db.transaction(() => {
          db.prepare(`
            UPDATE work_orders
            SET status = 'Cancelled',
                cancellation_status = 'APPROVED',
                cancellation_reason = ?,
                cancellation_requested_by = ?,
                cancellation_requested_at = datetime('now', '-5 hours'),
                updated_at = datetime('now', '-5 hours')
            WHERE id = ?
          `).run(cleanReason, user.id, wo.id);

          const pendingReq = db
            .prepare(`SELECT id FROM wo_cancellation_requests WHERE wo_id = ? AND status = 'PENDING' ORDER BY id DESC LIMIT 1`)
            .get(wo.id) as { id: number } | undefined;

          if (pendingReq) {
            db.prepare(`
              UPDATE wo_cancellation_requests
              SET status = 'APPROVED',
                  reviewed_by_id = ?,
                  reviewed_at = datetime('now', '-5 hours'),
                  review_notes = ?,
                  updated_at = datetime('now', '-5 hours')
              WHERE id = ?
            `).run(user.id, `Bulk cancelled: ${cleanReason}`, pendingReq.id);
          } else {
            db.prepare(`
              INSERT INTO wo_cancellation_requests (
                wo_id, requested_by_id, current_status, reason, status, reviewed_by_id, reviewed_at, created_at, updated_at
              )
              VALUES (?, ?, ?, ?, 'APPROVED', ?, datetime('now', '-5 hours'), datetime('now', '-5 hours'), datetime('now', '-5 hours'))
            `).run(wo.id, user.id, wo.status, cleanReason, user.id);
          }

          db.prepare(`
            INSERT INTO wo_history (wo_id, user_id, action, old_status, new_status, details)
            VALUES (?, ?, 'Cancelled Work Order', ?, 'Cancelled', ?)
          `).run(
            wo.id,
            user.id,
            wo.status,
            `[Bulk Cancel] Work order marked as Cancelled by ${user.name} (${user.role}). Reason: "${cleanReason}".`
          );
        })();

        insertWoCommentWithPpwSync(db, {
          woId: wo.id,
          userId: user.id,
          comment: `[Cancellation Reason]: ${cleanReason}`,
          type: 'general',
        });

        succeeded.push({
          id: wo.id,
          wo_number: wo.wo_number,
          previous_status: wo.status,
          new_status: 'Cancelled',
        });
      } else {
        const existingPending = db
          .prepare(`SELECT id FROM wo_cancellation_requests WHERE wo_id = ? AND status = 'PENDING'`)
          .get(wo.id);
        if (existingPending) {
          skipped.push({ id: woId, wo_number: wo.wo_number, reason: 'Cancellation request already pending' });
          continue;
        }

        db.transaction(() => {
          db.prepare(`
            INSERT INTO wo_cancellation_requests (
              wo_id, requested_by_id, current_status, reason, status, created_at, updated_at
            )
            VALUES (?, ?, ?, ?, 'PENDING', datetime('now', '-5 hours'), datetime('now', '-5 hours'))
          `).run(wo.id, user.id, wo.status, cleanReason);

          db.prepare(`
            UPDATE work_orders
            SET cancellation_status = 'PENDING_APPROVAL',
                cancellation_reason = ?,
                cancellation_requested_by = ?,
                cancellation_requested_at = datetime('now', '-5 hours'),
                updated_at = datetime('now', '-5 hours')
            WHERE id = ?
          `).run(cleanReason, user.id, wo.id);

          db.prepare(`
            INSERT INTO wo_history (wo_id, user_id, action, old_status, new_status, details)
            VALUES (?, ?, 'Cancellation Requested', ?, ?, ?)
          `).run(
            wo.id,
            user.id,
            wo.status,
            wo.status,
            `[Bulk Cancel Request] Cancellation requested by ${user.name} (${user.role}). Reason: "${cleanReason}". Awaiting approval from HOD, Manager, or BDO Manager.`
          );
        })();

        insertWoCommentWithPpwSync(db, {
          woId: wo.id,
          userId: user.id,
          comment: `[Cancellation Request]: ${cleanReason}`,
          type: 'general',
        });

        succeeded.push({
          id: wo.id,
          wo_number: wo.wo_number,
          previous_status: wo.status,
          new_status: wo.status,
        });
      }
    }

    if (!isManagement && succeeded.length > 0) {
      const sampleRefs = succeeded.slice(0, 5).map(s => s.wo_number).join(', ');
      const suffix = succeeded.length > 5 ? ` +${succeeded.length - 5} more` : '';
      createNotification({
        department: 'PRESERVATION',
        category: 'cancellation',
        severity: 'warning',
        title: `Bulk Cancellation Requested (${succeeded.length} WO${succeeded.length === 1 ? '' : 's'})`,
        message: `${user.name} (${user.role}) requested cancellation for ${succeeded.length} work order${succeeded.length === 1 ? '' : 's'} (${sampleRefs}${suffix}). Reason: "${cleanReason}"`,
        link: '/work-orders?filter=cancellation_requests',
        entity_type: 'work_order',
        entity_id: succeeded[0].id,
        entity_ref: sampleRefs,
        actor_id: user.id,
        actor_name: user.name,
        target_roles: 'HOD,MANAGER,BDO_MANAGER',
      });
    }

    const mode = isManagement ? 'direct' : 'request';
    const summary = isManagement
      ? `Cancelled ${succeeded.length} work order${succeeded.length === 1 ? '' : 's'}${skipped.length > 0 ? ` (${skipped.length} skipped)` : ''}.`
      : `Submitted cancellation requests for ${succeeded.length} work order${succeeded.length === 1 ? '' : 's'}${skipped.length > 0 ? ` (${skipped.length} skipped)` : ''}.`;

    return NextResponse.json({
      success: true,
      action,
      mode,
      succeededCount: succeeded.length,
      skippedCount: skipped.length,
      succeeded,
      skipped,
      message: summary,
    });
  } catch (err: any) {
    console.error('Bulk work order action failed:', err);
    return NextResponse.json(
      { error: err?.message || 'Failed to perform bulk work order action' },
      { status: 500 }
    );
  }
}
