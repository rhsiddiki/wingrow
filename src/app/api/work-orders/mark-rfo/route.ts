import { NextRequest, NextResponse } from 'next/server';
import { resolveApiCaller } from '@/lib/apiAuth';
import { getDb, getCroAssignedLlcIds } from '@/lib/db';
import { getUtcMinus5DateStr, getUtcMinus5DateTimeStr } from '@/lib/timezone';
import { isAdmin } from '@/lib/auth';

interface MarkRfoItemResult {
  wo_number: string;
  success: boolean;
  message: string;
  already_rfo?: boolean;
  workOrder?: any;
  error?: string;
}

/**
 * Core business logic to mark a single Preservation work order as RFO based on wo_number
 */
async function processMarkRfo(
  woNumberRaw: string,
  callerUser: any,
  isThirdParty: boolean,
  options: {
    notes?: string | null;
    comment?: string | null;
    rfo_date?: string | null;
    cro_id?: number | null;
    force?: boolean;
  }
): Promise<MarkRfoItemResult> {
  const db = getDb();
  const cleanWoNumber = String(woNumberRaw || '').trim();

  if (!cleanWoNumber) {
    return {
      wo_number: woNumberRaw,
      success: false,
      error: 'Work Order number is required.',
      message: 'Work Order number cannot be empty.',
    };
  }

  // Lookup work order in Preservation department
  const wo = db.prepare(`
    SELECT wo.*, 
           l.name as llc_name, 
           c.name as client_name,
           cro.name as assigned_cro_name,
           bdo.name as assigned_bdo_name
    FROM work_orders wo
    LEFT JOIN llcs l ON wo.llc_id = l.id
    LEFT JOIN clients c ON wo.client_id = c.id
    LEFT JOIN users cro ON wo.assigned_cro_id = cro.id
    LEFT JOIN users bdo ON wo.assigned_bdo_id = bdo.id
    WHERE LOWER(TRIM(wo.wo_number)) = LOWER(?)
      AND (wo.department = 'PRESERVATION' OR wo.department IS NULL)
    LIMIT 1
  `).get(cleanWoNumber) as any;

  if (!wo) {
    return {
      wo_number: cleanWoNumber,
      success: false,
      error: `Preservation work order "${cleanWoNumber}" not found.`,
      message: `No active work order found matching WO# "${cleanWoNumber}" in Preservation department.`,
    };
  }

  // RBAC & Permission Enforcement
  const isHodOrManager = isAdmin(callerUser.role) || callerUser.role === 'ACCOUNTS' || isThirdParty;
  if (!isHodOrManager) {
    if (callerUser.role === 'BDO') {
      return {
        wo_number: cleanWoNumber,
        success: false,
        error: 'Forbidden: BDO role cannot mark work orders as RFO. Only CRO, HOD, or Managers have permission.',
        message: 'Permission denied for role BDO.',
      };
    }

    if (callerUser.role === 'CRO') {
      const allowedLlcIds = getCroAssignedLlcIds(callerUser.id);
      if (!wo.llc_id || !allowedLlcIds.includes(wo.llc_id)) {
        return {
          wo_number: cleanWoNumber,
          success: false,
          error: `Forbidden: You only have permission to mark work orders of your assigned LLC. This work order belongs to "${wo.llc_name || 'unassigned'}".`,
          message: 'Cross-LLC permission denied.',
        };
      }
    }
  }

  // Status Lifecycle Validations
  if (wo.status === 'Cancelled') {
    return {
      wo_number: cleanWoNumber,
      success: false,
      error: `Work order "${cleanWoNumber}" is Cancelled and cannot be marked as RFO.`,
      message: 'Cannot mark cancelled work order as RFO.',
    };
  }

  if (wo.status === 'Closed' || wo.status === 'Paid & Closed') {
    return {
      wo_number: cleanWoNumber,
      success: false,
      error: `Work order "${cleanWoNumber}" is Closed (${wo.status}) and cannot be marked as RFO without management reopening.`,
      message: 'Cannot mark closed work order as RFO.',
    };
  }

  const isAlreadyMarkedRfo = Boolean(wo.rfo_date && wo.status !== 'Pending RFO' && wo.status !== 'In field Submitted' && wo.status !== 'In field Submission');
  if (isAlreadyMarkedRfo && !options.force) {
    return {
      wo_number: cleanWoNumber,
      success: true,
      already_rfo: true,
      message: `Work order "${cleanWoNumber}" is already marked as RFO on ${wo.rfo_date} (Current Status: "${wo.status}"). Use force: true to re-mark.`,
      workOrder: wo,
    };
  }

  // Determine RFO date (standardized US Eastern UTC - 5)
  const effectiveRfoDate = options.rfo_date ? String(options.rfo_date).trim() : getUtcMinus5DateStr();
  const nowUs = getUtcMinus5DateTimeStr();

  // Determine assigned CRO
  let targetCroId = wo.assigned_cro_id;
  if (options.cro_id) {
    targetCroId = Number(options.cro_id);
  } else if (!targetCroId && callerUser.role === 'CRO') {
    targetCroId = callerUser.id;
  }

  const previousStatus = wo.status;

  // Preservation: if the WO went through In field Submission/Submitted and already has a BDO,
  // auto-assign it to that same BDO on RFO (skip Need to Assign) -> 'Not in Action'.
  const wasInField = previousStatus === 'In field Submitted' || previousStatus === 'In field Submission' || wo.in_field_submitted === 1;
  const autoAssignBdoId = wasInField && wo.assigned_bdo_id ? wo.assigned_bdo_id : null;
  const targetStatus = autoAssignBdoId ? 'Not in Action' : 'Need to Assign';

  // Update work order in SQLite
  db.prepare(`
    UPDATE work_orders 
    SET status = ?, 
        rfo_date = ?, 
        assigned_cro_id = coalesce(assigned_cro_id, ?),
        updated_at = ? 
    WHERE id = ?
  `).run(targetStatus, effectiveRfoDate, targetCroId, nowUs, wo.id);

  // Compile audit details
  const noteContent = (options.notes || options.comment || '').trim();
  const noteSuffix = noteContent ? ` Notes: "${noteContent}".` : '';
  const rfoDetails = autoAssignBdoId
    ? `Marked as RFO on ${effectiveRfoDate} by ${callerUser.name} via RFO API after in-field submission.${noteSuffix} Auto-assigned to in-field BDO ${wo.assigned_bdo_name || `#${autoAssignBdoId}`} (skipped Need to Assign). Status: Not in Action.`
    : wasInField
      ? `Marked as RFO on ${effectiveRfoDate} by ${callerUser.name} via RFO API after in-field submission.${noteSuffix} No BDO was assigned, so transferred to HOD/Manager as Need to Assign.`
      : `Marked as RFO on ${effectiveRfoDate} by ${callerUser.name} via RFO API.${noteSuffix} Work order verified and ready for HOD/Manager to assign to BDO.`;

  db.prepare(`
    INSERT INTO wo_history (wo_id, user_id, action, old_status, new_status, details) 
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(wo.id, callerUser.id, 'Marked as RFO (Ready for Office)', previousStatus, targetStatus, rfoDetails);

  // If a note/comment was provided, insert comment and queue for PPW Job Note push if automation enabled
  if (noteContent) {
    const llcRow = wo.llc_id
      ? (db.prepare('SELECT ppw_automation_enabled FROM llcs WHERE id = ?').get(wo.llc_id) as { ppw_automation_enabled: number } | undefined)
      : null;
    const isPpwAuto = llcRow?.ppw_automation_enabled === 1;
    const syncStatus = isPpwAuto ? 'queued' : 'skipped';
    const syncResponse = isPpwAuto ? 'Queued for automated PPW Job Note push' : null;

    db.prepare(`
      INSERT INTO wo_comments (wo_id, user_id, comment, type, ppw_sync_status, ppw_sync_response) 
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(wo.id, callerUser.id, `[RFO Note]: ${noteContent}`, 'general', syncStatus, syncResponse);

    if (isPpwAuto) {
      import('@/lib/ppwAutomationService')
        .then(m => m.triggerPpwQueueProcessing())
        .catch(err => console.error('Failed to trigger PPW queue processing:', err));
    }
  }

  // Re-fetch updated work order record
  const updatedWo = db.prepare(`
    SELECT wo.*, 
           l.name as llc_name, 
           c.name as client_name,
           cro.name as assigned_cro_name,
           bdo.name as assigned_bdo_name
    FROM work_orders wo
    LEFT JOIN llcs l ON wo.llc_id = l.id
    LEFT JOIN clients c ON wo.client_id = c.id
    LEFT JOIN users cro ON wo.assigned_cro_id = cro.id
    LEFT JOIN users bdo ON wo.assigned_bdo_id = bdo.id
    WHERE wo.id = ?
  `).get(wo.id) as any;

  return {
    wo_number: cleanWoNumber,
    success: true,
    message: `Work order "${cleanWoNumber}" successfully marked as RFO (Status updated to "${targetStatus}").`,
    workOrder: updatedWo,
  };
}

/**
 * POST /api/work-orders/mark-rfo
 * Accepts JSON body or Form data:
 * {
 *   "wo_number": "2801118-1",        // required (or array wo_numbers: ["2801118-1", "M15616324"])
 *   "notes": "Verified photos and ready for office", // optional
 *   "comment": "Optional comment text",              // optional alias for notes
 *   "rfo_date": "2026-11-24",        // optional YYYY-MM-DD (defaults to today US Eastern)
 *   "cro_id": 15,                    // optional explicit CRO assignment
 *   "force": false                   // optional re-mark if already RFO
 * }
 */
export async function POST(request: NextRequest) {
  try {
    const { user, isThirdParty } = await resolveApiCaller(request);

    let body: any = {};
    const contentType = request.headers.get('content-type') || '';
    if (contentType.includes('application/json')) {
      body = await request.json().catch(() => ({}));
    } else if (contentType.includes('application/x-www-form-urlencoded') || contentType.includes('multipart/form-data')) {
      const formData = await request.formData().catch(() => null);
      if (formData) {
        body = Object.fromEntries(formData.entries());
      }
    } else {
      // Fallback try reading json
      body = await request.json().catch(() => ({}));
    }

    // Extract work order number(s)
    const singleWo = body.wo_number || body.woNumber || body.wo_num || body.wo;
    const batchWos = body.wo_numbers || body.woNumbers;

    const notes = body.notes || body.comment || null;
    const rfo_date = body.rfo_date || body.rfoDate || null;
    const cro_id = body.cro_id ? Number(body.cro_id) : (body.assigned_cro_id ? Number(body.assigned_cro_id) : null);
    const force = Boolean(body.force);

    // Support batch processing if wo_numbers is an array or comma-separated list
    let woList: string[] = [];
    if (Array.isArray(batchWos) && batchWos.length > 0) {
      woList = batchWos.map(w => String(w).trim()).filter(Boolean);
    } else if (typeof batchWos === 'string' && batchWos.trim()) {
      woList = batchWos.split(',').map(w => w.trim()).filter(Boolean);
    } else if (singleWo) {
      woList = [String(singleWo).trim()];
    }

    if (woList.length === 0) {
      return NextResponse.json({
        success: false,
        error: 'Missing required field: "wo_number" (or "wo_numbers" array for batch).',
        examplePayload: {
          wo_number: '2801118-1',
          notes: 'Verified photos on site and marked ready for office assignment',
          rfo_date: getUtcMinus5DateStr(),
        },
      }, { status: 400 });
    }

    // If single work order requested
    if (woList.length === 1) {
      const result = await processMarkRfo(woList[0], user, isThirdParty, {
        notes,
        comment: body.comment,
        rfo_date,
        cro_id,
        force,
      });

      if (!result.success) {
        const statusCode = result.error?.includes('not found')
          ? 404
          : result.error?.includes('Forbidden')
          ? 403
          : 400;
        return NextResponse.json(result, { status: statusCode });
      }

      return NextResponse.json(result, { status: 200 });
    }

    // If multiple work orders requested (batch)
    const results: MarkRfoItemResult[] = [];
    let successCount = 0;
    let failCount = 0;

    for (const itemWo of woList) {
      const res = await processMarkRfo(itemWo, user, isThirdParty, {
        notes,
        comment: body.comment,
        rfo_date,
        cro_id,
        force,
      });
      if (res.success) {
        successCount++;
      } else {
        failCount++;
      }
      results.push(res);
    }

    return NextResponse.json({
      success: failCount === 0,
      totalRequested: woList.length,
      successCount,
      failCount,
      results,
    }, { status: failCount === 0 ? 200 : 207 });

  } catch (error: any) {
    console.error('Error in POST /api/work-orders/mark-rfo:', error);
    return NextResponse.json({
      success: false,
      error: error.message || 'Internal Server Error while marking work order as RFO.',
    }, { status: 500 });
  }
}

/**
 * GET /api/work-orders/mark-rfo
 * - If query parameter ?wo_number=... is present, executes the RFO action.
 * - If no query parameter is provided, returns API specifications, usage documentation, and examples.
 */
export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  const woNumberParam = searchParams.get('wo_number') || searchParams.get('woNumber') || searchParams.get('wo');

  if (woNumberParam) {
    try {
      const { user, isThirdParty } = await resolveApiCaller(request);
      const notes = searchParams.get('notes') || searchParams.get('comment') || null;
      const rfo_date = searchParams.get('rfo_date') || null;
      const cro_id = searchParams.get('cro_id') ? Number(searchParams.get('cro_id')) : null;
      const force = searchParams.get('force') === 'true' || searchParams.get('force') === '1';

      const result = await processMarkRfo(woNumberParam, user, isThirdParty, {
        notes,
        rfo_date,
        cro_id,
        force,
      });

      if (!result.success) {
        const statusCode = result.error?.includes('not found')
          ? 404
          : result.error?.includes('Forbidden')
          ? 403
          : 400;
        return NextResponse.json(result, { status: statusCode });
      }

      return NextResponse.json(result, { status: 200 });
    } catch (error: any) {
      return NextResponse.json({
        success: false,
        error: error.message || 'Error processing RFO request.',
      }, { status: 500 });
    }
  }

  // Return API documentation specifications
  const host = request.headers.get('host') || 'localhost:3000';
  const protocol = request.headers.get('x-forwarded-proto') || 'http';
  const baseUrl = `${protocol}://${host}`;

  return NextResponse.json({
    success: true,
    endpoint: '/api/work-orders/mark-rfo',
    alternativeEndpoints: ['/api/preservation/mark-rfo'],
    method: 'POST (also supports GET with ?wo_number=...)',
    description: 'Marks a Preservation Work Order as RFO (Ready for Office) based on WO Number. Transitions status to "Need to Assign", sets rfo_date (US Eastern Time UTC - 5), assigns CRO, logs audit history, and queues PPW Job Note synchronization if enabled.',
    department: 'PRESERVATION',
    targetStatus: 'Need to Assign',
    standardTimezone: 'US Eastern Time (UTC - 05:00)',
    currentServerEasternDate: getUtcMinus5DateStr(),
    requiredFields: [
      { field: 'wo_number', type: 'string', description: 'Work Order number (e.g. "2801118-1", "M15616324")' },
    ],
    optionalFields: [
      { field: 'notes', type: 'string', description: 'Explanation or instructions for office assignment. Also queued to PPW Job Notes if LLC automation is active.' },
      { field: 'comment', type: 'string', description: 'Alias for notes.' },
      { field: 'rfo_date', type: 'string', description: 'Date in YYYY-MM-DD format (defaults to current US Eastern date).' },
      { field: 'cro_id', type: 'number', description: 'Explicit User ID of the CRO to assign.' },
      { field: 'force', type: 'boolean', description: 'Force re-marking as RFO even if already marked (defaults to false).' },
      { field: 'wo_numbers', type: 'array of strings', description: 'Batch processing list of WO numbers.' },
    ],
    authentication: {
      session: 'Active browser login cookie (JWT auth_token)',
      bearer: 'Authorization: Bearer <jwt_or_api_key>',
      header: 'X-API-Key: <api_secret_key>',
      queryParam: '?api_key=<api_secret_key>',
    },
    curlExamples: {
      markSingleWo: `curl -X POST "${baseUrl}/api/work-orders/mark-rfo" \\
  -H "Content-Type: application/json" \\
  -H "X-API-Key: winbdo_live_secret_key_2026" \\
  -d '{
    "wo_number": "2801118-1",
    "notes": "Verified photos and ready for office assignment"
  }'`,
      markBatchWos: `curl -X POST "${baseUrl}/api/work-orders/mark-rfo" \\
  -H "Content-Type: application/json" \\
  -H "X-API-Key: winbdo_live_secret_key_2026" \\
  -d '{
    "wo_numbers": ["2801118-1", "M15616324"],
    "notes": "Batch verified RFO"
  }'`,
    },
  });
}
