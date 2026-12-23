import { insertWoCommentWithPpwSync } from '@/lib/ppwAutomationService';
import { NextRequest, NextResponse } from 'next/server';
import { getAuthUser, isAdmin, isHod } from '@/lib/auth';
import { resolveApiCaller } from '@/lib/apiAuth';
import { getDb, WorkOrder } from '@/lib/db';
import { enqueueWorkOrderSpam, markSpamImportedByWoNumber } from '@/lib/spamQueue';
import { getUtcMinus5DateStr, parseUsEasternToEpochMs } from '@/lib/timezone';

export async function GET(request: NextRequest) {
  const user = await getAuthUser(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const db = getDb();
  const { searchParams } = new URL(request.url);
  const status = searchParams.get('status');
  const priority = searchParams.get('priority');
  const search = searchParams.get('search');
  const bdoParam = searchParams.get('bdo_id') || searchParams.get('bdo') || searchParams.get('assigned_to');
  const llc = searchParams.get('llc') || searchParams.get('llc_id');
  const filter = searchParams.get('filter');
  const departmentParam = searchParams.get('department');
  const targetDepartment = (user.role !== 'SUPER_ADMIN' && user.role !== 'ACCOUNTS')
    ? (user.department || 'PRESERVATION')
    : (departmentParam && departmentParam !== 'ALL' ? departmentParam : null);

  let query = `
    SELECT wo.*, 
      c.name as client_name, 
      l.name as llc_name, 
      ct.name as team_name,
      bdo.name as bdo_name, 
      COALESCE(
        (SELECT GROUP_CONCAT(u.name, ', ') FROM wo_cro_assignments wca JOIN users u ON wca.cro_id = u.id WHERE wca.wo_id = wo.id),
        cro.name
      ) as cro_name,
      ab.name as assigned_by_name,
      pwo.wo_number as parent_wo_number,
      (SELECT COUNT(*) FROM work_orders cwo WHERE cwo.parent_wo_id = wo.id) as child_count,
      COALESCE(
        NULLIF((SELECT GROUP_CONCAT(wc.name, ', ') FROM wo_contractors wc WHERE wc.wo_id = wo.id), ''),
        NULLIF(wo.vendor_name, '')
      ) as contractor_name,
      COALESCE(
        (SELECT wc.phone FROM wo_contractors wc WHERE wc.wo_id = wo.id ORDER BY wc.is_primary DESC, wc.id ASC LIMIT 1),
        wo.vendor_phone
      ) as contractor_phone,
      (SELECT wc.preservation_contractor_id FROM wo_contractors wc WHERE wc.wo_id = wo.id ORDER BY wc.is_primary DESC, wc.id ASC LIMIT 1) as preservation_contractor_id
    FROM work_orders wo
    LEFT JOIN work_orders pwo ON wo.parent_wo_id = pwo.id
    LEFT JOIN clients c ON wo.client_id = c.id
    LEFT JOIN llcs l ON wo.llc_id = l.id
    LEFT JOIN cro_teams ct ON (wo.assigned_team_id = ct.id OR (wo.assigned_team_id IS NULL AND l.team_id = ct.id))
    LEFT JOIN users bdo ON wo.assigned_bdo_id = bdo.id
    LEFT JOIN users cro ON wo.assigned_cro_id = cro.id
    LEFT JOIN users ab ON wo.assigned_by_id = ab.id
    WHERE 1=1
  `;
  const params: (string | number)[] = [];

  if (targetDepartment) {
    query += " AND (wo.department = ? OR (wo.department IS NULL AND ? = 'PRESERVATION'))";
    params.push(targetDepartment, targetDepartment);
  }

  // Role-based filtering
  const isHodOrManager = user.role === 'SUPER_ADMIN' || user.role === 'HOD' || user.role === 'MANAGER' || user.role === 'BDO_MANAGER' || user.role === 'ACCOUNTS';
  if (isHodOrManager) {
    // HOD, Manager, Super Admin, and Accounts can see everything across all LLCs
  } else if (user.role === 'BDO') {
    const todayUs = getUtcMinus5DateStr();
    query += ` AND wo.assigned_bdo_id = ? 
      AND NOT (
        wo.status IN ('Submitted', 'Re-submitted', 'Re-Submitted') 
        AND COALESCE(
          substr(wo.submitted_at, 1, 10),
          (SELECT substr(h.created_at, 1, 10) FROM wo_history h WHERE h.wo_id = wo.id AND h.new_status IN ('Submitted', 'Re-submitted', 'Re-Submitted') ORDER BY h.id DESC LIMIT 1),
          substr(wo.updated_at, 1, 10)
        ) != ?
      )`;
    params.push(user.id, todayUs);
  } else if (user.role === 'CRO') {
    if (targetDepartment === 'PRESERVATION') {
      query += ` AND wo.llc_id IN (
        SELECT llc_id FROM llc_cro_assignments WHERE cro_id = ?
        UNION
        SELECT l.id FROM llcs l JOIN cro_team_members ctm ON l.team_id = ctm.team_id WHERE ctm.cro_id = ?
      )`;
      params.push(user.id, user.id);
    } else {
      query += ` AND (
        wo.assigned_team_id IN (SELECT team_id FROM cro_team_members WHERE cro_id = ?)
        OR wo.llc_id IN (SELECT id FROM llcs WHERE team_id IN (SELECT team_id FROM cro_team_members WHERE cro_id = ?))
        OR wo.assigned_cro_id = ? 
        OR wo.id IN (SELECT wo_id FROM wo_cro_assignments WHERE cro_id = ?) 
        OR wo.llc_id IN (SELECT llc_id FROM llc_cro_assignments WHERE cro_id = ?)
      )`;
      params.push(user.id, user.id, user.id, user.id, user.id);
    }
  }

  if (filter === 'imported_today') {
    query += " AND (date(wo.created_at) = date('now', '-5 hours') OR date(wo.created_date) = date('now', '-5 hours'))";
  } else if (filter === 'overdue') {
    query += " AND wo.due_date < date('now', '-5 hours') AND wo.status NOT IN ('Paid & Closed', 'Closed', 'Cancelled')";
  } else if (filter === 'urgent') {
    query += " AND wo.priority = 'Urgent' AND wo.status NOT IN ('Paid & Closed', 'Closed', 'Cancelled')";
  } else if (filter === 'cancellation_requests') {
    query += " AND wo.cancellation_status = 'PENDING_APPROVAL'";
  } else if (filter === 'need_to_assign') {
    query += " AND (wo.status = 'Need to Assign' OR (wo.status = 'In field Submission' AND wo.assigned_bdo_id IS NULL))";
  } else if (filter === 'in_progress') {
    query += " AND (wo.status = 'In Progress' OR (wo.status = 'In field Submission' AND wo.assigned_bdo_id IS NOT NULL))";
  }

  const rawStatuses = searchParams.getAll('status');
  if (rawStatuses.length > 0 && !rawStatuses.includes('all')) {
    const KNOWN_STATUSES = [
      'Imported',
      'Assigned',
      'Scheduled',
      'In progress',
      'In Progress',
      'RFO',
      'Pending RFO',
      'In field Submission',
      'Need to Assign',
      'In field Submitted',
      'Saved & Follow Up',
      'Completion, Submitted, and Followup',
      'Follow Up',
      'Issue',
      'Submitted',
      'Re-submitted',
      'Re-Submitted',
      'Completion, Submitted Only',
      'TETP',
      'Waiting For Conjunction',
      'Submitted & No charge on V360',
      'No Charge in V360',
      'Vendor Submitted, Holding Contractor Invoice',
      'RTV',
      'Paid & Closed',
      'Closed',
      'Cancelled',
      'Not in Action'
    ];

    const parsedStatuses: string[] = [];

    for (const raw of rawStatuses) {
      if (!raw || raw === 'all') continue;

      if (raw.includes('|')) {
        for (const p of raw.split('|')) {
          const trimmed = p.trim();
          if (trimmed && !parsedStatuses.includes(trimmed)) parsedStatuses.push(trimmed);
        }
      } else if (KNOWN_STATUSES.includes(raw)) {
        if (!parsedStatuses.includes(raw)) parsedStatuses.push(raw);
      } else if (raw.includes(',')) {
        // Multi-status possibly containing status names with internal commas
        const sorted = [...KNOWN_STATUSES].sort((a, b) => b.length - a.length);
        let rem = raw;
        let matched = false;
        for (const k of sorted) {
          if (rem.includes(k)) {
            matched = true;
            if (!parsedStatuses.includes(k)) parsedStatuses.push(k);
            rem = rem.replace(k, '');
          }
        }
        if (!matched) {
          for (const p of raw.split(',')) {
            const trimmed = p.trim();
            if (trimmed && !parsedStatuses.includes(trimmed)) parsedStatuses.push(trimmed);
          }
        }
      } else {
        if (!parsedStatuses.includes(raw)) parsedStatuses.push(raw);
      }
    }

    const hasCancelReqFilter = parsedStatuses.includes('Pending Cancellation') || parsedStatuses.includes('Cancellation Requested');
    const normalStatuses = parsedStatuses
      .filter(s => s !== 'Pending Cancellation' && s !== 'Cancellation Requested')
      .map(s => (s === 'No Charge in V360' ? 'Submitted & No charge on V360' : s));

    if (hasCancelReqFilter && normalStatuses.length === 0) {
      query += " AND wo.cancellation_status = 'PENDING_APPROVAL'";
    } else if (hasCancelReqFilter && normalStatuses.length > 0) {
      query += ` AND (wo.status IN (${normalStatuses.map(() => '?').join(', ')}) OR wo.cancellation_status = 'PENDING_APPROVAL')`;
      params.push(...normalStatuses);
    } else if (normalStatuses.length === 1) {
      query += ' AND wo.status = ?';
      params.push(normalStatuses[0]);
    } else if (normalStatuses.length > 1) {
      query += ` AND wo.status IN (${normalStatuses.map(() => '?').join(', ')})`;
      params.push(...normalStatuses);
    }
  }

  const cancellationStatusParam = searchParams.get('cancellation_status');
  if (cancellationStatusParam) {
    query += ' AND wo.cancellation_status = ?';
    params.push(cancellationStatusParam);
  }
  if (priority && priority !== 'all') {
    query += ' AND wo.priority = ?';
    params.push(priority);
  }
  if (llc && llc !== 'all') {
    if (!isNaN(Number(llc))) {
      query += ' AND wo.llc_id = ?';
      params.push(Number(llc));
    } else {
      query += ' AND (l.name = ? OR wo.llc_id = ?)';
      params.push(llc, llc);
    }
  }
  const client = searchParams.get('client') || searchParams.get('client_id');
  if (client && client !== 'all') {
    if (!isNaN(Number(client))) {
      query += ' AND wo.client_id = ?';
      params.push(Number(client));
    } else {
      query += ' AND (c.name = ? OR wo.client_id = ?)';
      params.push(client, client);
    }
  }
  const stateParam = searchParams.get('state');
  if (stateParam && stateParam !== 'all') {
    query += ' AND wo.state = ?';
    params.push(stateParam.trim().toUpperCase());
  }
  if (search) {
    query += ' AND (wo.wo_number LIKE ? OR wo.address LIKE ? OR c.name LIKE ? OR l.name LIKE ? OR wo.vendor_name LIKE ? OR EXISTS (SELECT 1 FROM wo_contractors wc WHERE wc.wo_id = wo.id AND wc.name LIKE ?))';
    params.push(`%${search}%`, `%${search}%`, `%${search}%`, `%${search}%`, `%${search}%`, `%${search}%`);
  }
  const canFilterByBdo = isAdmin(user.role) || user.role === 'ACCOUNTS';
  if (bdoParam && bdoParam !== 'all' && canFilterByBdo) {
    query += ' AND wo.assigned_bdo_id = ?';
    params.push(Number(bdoParam));

    // For Preservation: When filtering by BDO, exclude submitted and closed work orders so only active workload is shown
    const isPreservationScope = targetDepartment === 'PRESERVATION' || !targetDepartment;
    if (isPreservationScope) {
      query += ` AND wo.status NOT IN (
        'Submitted', 'Re-submitted', 'Re-Submitted', 'Completion, Submitted Only',
        'TETP', 'Waiting For Conjunction', 'Submitted & No charge on V360', 'No Charge in V360',
        'Vendor Submitted, Holding Contractor Invoice', 'Paid & Closed', 'Closed'
      )`;
    }
  }
  const addressParam = searchParams.get('address');
  if (addressParam) {
    query += ' AND (LOWER(TRIM(wo.address)) = LOWER(TRIM(?)) OR LOWER(wo.address) LIKE LOWER(?))';
    params.push(addressParam.trim(), `%${addressParam.trim()}%`);
  }
  const workTypeParam = searchParams.get('work_type');
  if (workTypeParam && workTypeParam !== 'all') {
    query += " AND LOWER(TRIM(COALESCE(NULLIF(TRIM(wo.work_type), ''), 'Bid Request'))) = LOWER(TRIM(?))";
    params.push(workTypeParam);
  }

  query += ' ORDER BY CASE wo.priority WHEN \'Urgent\' THEN 1 WHEN \'High\' THEN 2 WHEN \'Medium\' THEN 3 WHEN \'Low\' THEN 4 END, wo.updated_at DESC';

  const workOrders = db.prepare(query).all(...params) as WorkOrder[];

  // Check for RTV auto-escalation (48 hours)
  const now = new Date();
  for (const wo of workOrders) {
    if (wo.status === 'RTV' && wo.rtv_at) {
      const rtvMs = parseUsEasternToEpochMs(wo.rtv_at);
      if (rtvMs === null) continue;
      const diffHours = (now.getTime() - rtvMs) / (1000 * 60 * 60);
      if (diffHours >= 48) {
        const newPriority = wo.priority === 'Urgent' ? 'Urgent' : 'High';
        db.prepare("UPDATE work_orders SET status = ?, issue_type = ?, priority = ?, updated_at = datetime('now', '-5 hours') WHERE id = ?")
          .run('Issue', 'Client', newPriority, wo.id);
        db.prepare('INSERT INTO wo_history (wo_id, action, old_status, new_status, details) VALUES (?, ?, ?, ?, ?)')
          .run(wo.id, 'Auto-escalated: RTV exceeded 48 hours', 'RTV', 'Issue', `System automatically escalated this WO to Issue status with ${newPriority} priority after being in RTV for >48 hours.`);
        wo.status = 'Issue';
        wo.issue_type = 'Client';
        wo.priority = newPriority;
      }
    }
  }

  return NextResponse.json({ workOrders });
}

export async function POST(request: NextRequest) {
  try {
    // Resolve caller: supports active browser session, API key, or third-party integration
    const { user, isThirdParty } = await resolveApiCaller(request);

    const body = await request.json();
    const {
      wo_number, address, llc_id: reqLlcId, ppw, ppw_date, rfo_date, due_date, priority,
      assigned_bdo_id, assigned_cro_id, work_type: reqWorkType, invoice_amount: reqInvoiceAmount
    } = body;

    const db = getDb();

    const department = (isAdmin(user.role) || isThirdParty)
      ? (body.department || user.department || 'PRESERVATION')
      : (user.department || 'PRESERVATION');

    const isRd = department === 'RESIDENTIAL_DEVELOPMENT';
    const isPreservation = !department || department === 'PRESERVATION';

    // Permission guard: Admins/ThirdParty can create for any department.
    // In Residential Development, all team members and users in the department have permission to create RD work orders.
    // Non-admins in other departments cannot create work orders.
    if (!isAdmin(user.role) && !isThirdParty) {
      if (user.department !== 'RESIDENTIAL_DEVELOPMENT' || department !== 'RESIDENTIAL_DEVELOPMENT') {
        return NextResponse.json({ error: 'Permission denied: Only admins or Residential Development department members can create work orders.' }, { status: 403 });
      }
    }

    const reqClientName = (body.client_name || body.client) ? String(body.client_name || body.client).trim() : '';
    const reqLlcName = (body.llc_name || body.llc) ? String(body.llc_name || body.llc).trim() : '';
    const rawThirdPartyMsg = [
      wo_number ? `WO Number: ${wo_number}` : '',
      reqWorkType ? `Work Type: ${reqWorkType}` : '',
      address ? `Address: ${address}` : '',
      reqClientName ? `Client: ${reqClientName}` : '',
      reqLlcName ? `LLC: ${reqLlcName}` : '',
      due_date ? `Due Date: ${due_date}` : '',
      (body.approval_amount ?? reqInvoiceAmount) != null ? `Approval Amount: ${body.approval_amount ?? reqInvoiceAmount}` : '',
    ].filter(Boolean).join('\n') || JSON.stringify(body);

    const recordApiSpam = (reason: string) => {
      if (!isPreservation || !isThirdParty) return null;
      return enqueueWorkOrderSpam(db, {
        department: 'PRESERVATION',
        source: 'API',
        sender: body.sender || user.name || 'External API',
        sender_email: body.sender_email || user.email || null,
        raw_message: rawThirdPartyMsg,
        raw_payload: JSON.stringify(body),
        failure_reason: reason,
        parsed_wo_number: wo_number ? String(wo_number).trim() : null,
        parsed_address: address ? String(address).trim() : null,
        parsed_client_name: reqClientName || null,
        parsed_llc_name: reqLlcName || null,
        parsed_work_type: reqWorkType ? String(reqWorkType).trim() : 'Bid Request',
        parsed_invoice_amount: (body.approval_amount ?? reqInvoiceAmount) != null && (body.approval_amount ?? reqInvoiceAmount) !== ''
          ? Number(body.approval_amount ?? reqInvoiceAmount)
          : null,
        parsed_ppw: ppw ? String(ppw).trim() : null,
        parsed_ppw_date: ppw_date ? String(ppw_date).trim() : null,
        parsed_due_date: due_date ? String(due_date).trim() : null,
        parsed_priority: priority ? String(priority).trim() : 'Medium',
      });
    };

    let clientId = body.client_id ? Number(body.client_id) : null;
    let unmatchedClientName = '';

    // Support client lookup by name if client_id is not provided directly (common in third party apps)
    if (!clientId && reqClientName) {
      const clientRow = db.prepare(
        isPreservation
          ? "SELECT id FROM clients WHERE LOWER(TRIM(name)) = LOWER(?) AND (department = 'PRESERVATION' OR department IS NULL) LIMIT 1"
          : 'SELECT id FROM clients WHERE LOWER(TRIM(name)) = LOWER(?) AND (department = ? OR department IS NULL) LIMIT 1'
      ).get(...(isPreservation ? [reqClientName] : [reqClientName, department])) as { id: number } | undefined;
      if (clientRow) {
        clientId = clientRow.id;
      } else if (isPreservation && isThirdParty) {
        unmatchedClientName = reqClientName;
      }
    }

    // Default to the first active client in DB if none provided by third-party app
    if (!clientId && !unmatchedClientName) {
      const defaultClient = db.prepare(
        isPreservation
          ? "SELECT id FROM clients WHERE (department = 'PRESERVATION' OR department IS NULL) AND COALESCE(active, 1) = 1 ORDER BY id ASC LIMIT 1"
          : 'SELECT id FROM clients WHERE (department = ? OR department IS NULL) AND COALESCE(active, 1) = 1 ORDER BY id ASC LIMIT 1'
      ).get(...(isPreservation ? [] : [department])) as { id: number } | undefined;
      clientId = defaultClient ? defaultClient.id : 1;
    }

    if (!wo_number || !address) {
      const spamRes = recordApiSpam('Missing required fields (WO number and/or address)');
      return NextResponse.json(
        { error: 'WO number and address are required', ...(spamRes ? { spam_id: spamRes.id } : {}) },
        { status: 400 }
      );
    }

    // Check duplicate WO number
    const existing = db.prepare('SELECT id FROM work_orders WHERE wo_number = ?').get(wo_number);
    if (existing) {
      return NextResponse.json({ error: 'WO number already exists' }, { status: 409 });
    }

    if (isPreservation && isThirdParty && unmatchedClientName) {
      const reason = `Unmatched Client "${unmatchedClientName}" (not registered in Preservation)`;
      const spamRes = recordApiSpam(reason);
      return NextResponse.json(
        { error: `${reason}. Moved to Spam / Failed Imports queue.`, ...(spamRes ? { spam_id: spamRes.id } : {}) },
        { status: 400 }
      );
    }

    // Support LLC lookup by name if llc_id is not provided directly
    let llc_id = reqLlcId ? Number(reqLlcId) : null;
    if (!llc_id && reqLlcName) {
      const llcRow = db.prepare('SELECT id FROM llcs WHERE LOWER(TRIM(name)) = LOWER(?) AND (department = ? OR department IS NULL) LIMIT 1').get(reqLlcName, department) as { id: number } | undefined;
      if (llcRow) {
        llc_id = llcRow.id;
      } else if (isPreservation && isThirdParty) {
        const reason = `Unmatched LLC "${reqLlcName}" (not registered in Preservation)`;
        const spamRes = recordApiSpam(reason);
        return NextResponse.json(
          { error: `${reason}. Moved to Spam / Failed Imports queue.`, ...(spamRes ? { spam_id: spamRes.id } : {}) },
          { status: 400 }
        );
      }
    }

    // Preservation deactivation check: block new WOs for deactivated Client or LLC
    if (isPreservation) {
      const clientRecord = db.prepare('SELECT id, name, COALESCE(active, 1) as active FROM clients WHERE id = ?').get(clientId) as { id: number; name: string; active: number } | undefined;
      if (!clientRecord) {
        const reason = 'Client not found in system';
        const spamRes = recordApiSpam(reason);
        return NextResponse.json({ error: reason, ...(spamRes ? { spam_id: spamRes.id } : {}) }, { status: 400 });
      }
      if (clientRecord.active === 0) {
        const reason = `Deactivated Client "${clientRecord.name}": new work orders cannot be added or imported`;
        const spamRes = recordApiSpam(reason);
        return NextResponse.json(
          {
            error: `Client "${clientRecord.name}" is deactivated. Existing work orders remain available to work on, but no new work orders can be added or imported for this client.`,
            ...(spamRes ? { spam_id: spamRes.id } : {}),
          },
          { status: 400 }
        );
      }

      if (llc_id) {
        const llcRecord = db.prepare('SELECT id, name, COALESCE(active, 1) as active FROM llcs WHERE id = ?').get(llc_id) as { id: number; name: string; active: number } | undefined;
        if (!llcRecord) {
          const reason = 'LLC not found in system';
          const spamRes = recordApiSpam(reason);
          return NextResponse.json({ error: reason, ...(spamRes ? { spam_id: spamRes.id } : {}) }, { status: 400 });
        }
        if (llcRecord.active === 0) {
          const reason = `Deactivated LLC "${llcRecord.name}": new work orders cannot be added or imported`;
          const spamRes = recordApiSpam(reason);
          return NextResponse.json(
            {
              error: `LLC "${llcRecord.name}" is deactivated. Existing work orders remain available to work on, but no new work orders can be added or imported for this LLC.`,
              ...(spamRes ? { spam_id: spamRes.id } : {}),
            },
            { status: 400 }
          );
        }
      }
    }

    if (isPreservation && assigned_bdo_id) {
      return NextResponse.json({
        error: 'For Preservation department, a work order cannot be assigned to a BDO unless it is marked RFO.'
      }, { status: 400 });
    }

    const initialStatus = isRd ? 'Imported' : 'Pending RFO';
    const rdStage = isRd ? 'Imported' : null;
    const work_type = reqWorkType ? String(reqWorkType).trim() : 'Bid Request';
    // invoice_amount is the Approval Amount when the WO is received
    const approval_amount = (body.approval_amount !== null && body.approval_amount !== undefined && body.approval_amount !== '')
      ? Number(body.approval_amount)
      : ((reqInvoiceAmount !== null && reqInvoiceAmount !== undefined && reqInvoiceAmount !== '') ? Number(reqInvoiceAmount) : null);
    const invoice_amount = approval_amount;

    // client_invoice_amount: for RD defaults to Approval Amount (invoice_amount) unless explicitly specified
    const rawClientInv = isRd
      ? (body.client_invoice_amount ?? body.invoiced_amount_to_client)
      : body.client_invoice_amount;
    const client_invoice_amount = (rawClientInv !== null && rawClientInv !== undefined && rawClientInv !== '')
      ? Number(rawClientInv)
      : (isRd ? invoice_amount : null);
    const contractor_payment = (body.contractor_payment !== null && body.contractor_payment !== undefined && body.contractor_payment !== '')
      ? Number(body.contractor_payment)
      : null;
    const bid_count = (body.bid_count !== null && body.bid_count !== undefined && body.bid_count !== '')
      ? parseInt(String(body.bid_count), 10)
      : null;
    const bid_amount = (body.bid_amount !== null && body.bid_amount !== undefined && body.bid_amount !== '')
      ? Number(body.bid_amount)
      : null;

    let finalTeamId = body.assigned_team_id ? Number(body.assigned_team_id) : null;
    if (!finalTeamId && llc_id) {
      const llcRow = db.prepare('SELECT team_id FROM llcs WHERE id = ?').get(llc_id) as { team_id: number | null } | undefined;
      if (llcRow?.team_id) {
        finalTeamId = llcRow.team_id;
      }
    }

    const parent_wo_id = body.parent_wo_id ? Number(body.parent_wo_id) : null;
    const child_scope = body.child_scope ? String(body.child_scope).trim() : null;
    const material_cost = (body.material_cost !== null && body.material_cost !== undefined && body.material_cost !== '')
      ? Number(body.material_cost)
      : 0;

    // Normalize optional Residential-only fields (accepts string or structured JSON object/array)
    const normalizeOptionalText = (val: unknown): string | null => {
      if (val === null || val === undefined) return null;
      if (typeof val === 'string') {
        const trimmed = val.trim();
        return trimmed.length > 0 ? trimmed : null;
      }
      if (typeof val === 'object') {
        try {
          const serialized = JSON.stringify(val, null, 2);
          return serialized && serialized !== '{}' && serialized !== '[]' ? serialized : null;
        } catch {
          return null;
        }
      }
      const str = String(val).trim();
      return str.length > 0 ? str : null;
    };

    const resident_info = isRd
      ? normalizeOptionalText(body.resident_info ?? body.residentInfo ?? body.resident_information)
      : null;
    const wo_item_details = isRd
      ? normalizeOptionalText(body.wo_item_details ?? body.woItemDetails ?? body.item_details ?? body.wo_items)
      : null;

    const { getUtcMinus5DateTimeStr } = await import('@/lib/timezone');
    const { extractStateFromAddress } = await import('@/lib/stateParser');
    const state = body.state ? String(body.state).trim().toUpperCase() : extractStateFromAddress(address);
    const nowUs = getUtcMinus5DateTimeStr();
    const created_date = (body.received_date || body.created_date)
      ? String(body.received_date || body.created_date).trim()
      : nowUs;
    const initial_due_date = due_date || null;

    const result = db.prepare(`
      INSERT INTO work_orders (
        wo_number, address, state, client_id, llc_id, assigned_team_id, ppw, ppw_date,
        work_type, invoice_amount, client_invoice_amount, contractor_payment, material_cost, bid_count, bid_amount, in_field_submitted,
        rfo_date, due_date, initial_due_date, priority, assigned_bdo_id, assigned_cro_id, assigned_by_id, status, department, rd_stage,
        parent_wo_id, child_scope, resident_info, wo_item_details, created_date, created_at, updated_at
      )
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      wo_number, address, state, clientId, llc_id || null, finalTeamId || null, ppw || null, ppw_date || null,
      work_type, invoice_amount, client_invoice_amount, contractor_payment, material_cost, bid_count, bid_amount,
      rfo_date || null, due_date || null, initial_due_date, priority || 'Medium',
      assigned_bdo_id || null, assigned_cro_id || null,
      (assigned_bdo_id || assigned_cro_id) ? user.id : null,
      initialStatus, department, rdStage,
      parent_wo_id, child_scope, resident_info, wo_item_details, created_date, nowUs, nowUs
    );

    const newWoId = Number(result.lastInsertRowid);

    if (isPreservation) {
      markSpamImportedByWoNumber(db, String(wo_number), newWoId, user.id);
    }

    // Auto-assign CROs from Team + LLC team + any explicitly assigned CRO
    let targetCroIds: number[] = [];
    if (finalTeamId) {
      const teamCroRows = db.prepare('SELECT cro_id FROM cro_team_members WHERE team_id = ?').all(finalTeamId) as { cro_id: number }[];
      for (const r of teamCroRows) {
        if (!targetCroIds.includes(r.cro_id)) targetCroIds.push(r.cro_id);
      }
    }
    if (llc_id) {
      const croRows = db.prepare('SELECT cro_id FROM llc_cro_assignments WHERE llc_id = ?').all(llc_id) as { cro_id: number }[];
      for (const r of croRows) {
        if (!targetCroIds.includes(r.cro_id)) targetCroIds.push(r.cro_id);
      }
    }
    if (assigned_cro_id && !targetCroIds.includes(Number(assigned_cro_id))) {
      targetCroIds.push(Number(assigned_cro_id));
    }
    if (targetCroIds.length > 0) {
      const insCro = db.prepare('INSERT OR IGNORE INTO wo_cro_assignments (wo_id, cro_id) VALUES (?, ?)');
      for (const cid of targetCroIds) {
        insCro.run(newWoId, cid);
      }
    }

    // Log history
    const creationDetails = isThirdParty
      ? `Created via External API / Third-Party Integration. Work Type: ${work_type}${invoice_amount != null ? `, Approval Amount: $${invoice_amount.toFixed(2)}` : ''}.`
      : `Created by ${user.name}. Work Type: ${work_type}${invoice_amount != null ? `, Approval Amount: $${invoice_amount.toFixed(2)}` : ''}.`;
    db.prepare('INSERT INTO wo_history (wo_id, user_id, action, new_status, details) VALUES (?, ?, ?, ?, ?)')
      .run(newWoId, user.id, 'Work Order created', initialStatus, creationDetails);

    if (assigned_bdo_id) {
      const bdo = db.prepare('SELECT name FROM users WHERE id = ?').get(assigned_bdo_id) as { name: string };
      db.prepare('INSERT INTO wo_history (wo_id, user_id, action, details) VALUES (?, ?, ?, ?)')
        .run(newWoId, user.id, `Assigned BDO: ${bdo?.name}`, `Assigned to ${bdo?.name} upon creation.`);
    }

    if (targetCroIds.length > 0) {
      const croUsers = db.prepare(`SELECT name FROM users WHERE id IN (${targetCroIds.map(() => '?').join(',')})`).all(...targetCroIds) as { name: string }[];
      db.prepare('INSERT INTO wo_history (wo_id, user_id, action, details) VALUES (?, ?, ?, ?)')
        .run(newWoId, user.id, `Assigned LLC CRO Team: ${croUsers.map(u => u.name).join(', ')}`, `Assigned LLC CRO team upon creation.`);
    }

    // Insert general comment if provided
    const generalComment = (body.comment || body.general_comment || body.comments || body.notes || '').toString().trim();
    if (generalComment) {
      insertWoCommentWithPpwSync(db, {
        woId: newWoId,
        userId: user.id,
        comment: generalComment,
        type: 'general',
      });

      db.prepare('INSERT INTO wo_history (wo_id, user_id, action, details) VALUES (?, ?, ?, ?)')
        .run(newWoId, user.id, 'Comment added', `General comment added: "${generalComment.length > 80 ? generalComment.substring(0, 77) + '...' : generalComment}"`);
    }

    return NextResponse.json({
      success: true,
      id: newWoId,
      wo_number,
      status: initialStatus,
      work_type,
      approval_amount,
      invoice_amount,
      ...(isRd ? { client_invoice_amount } : {}),
      received_date: created_date,
      created_date,
      ...(isRd ? { resident_info, wo_item_details } : {}),
      comment: generalComment || null,
      message: 'Work order created successfully'
    }, { status: 201 });
  } catch (err: any) {
    console.error('Work order creation error:', err);
    return NextResponse.json({ error: err.message || 'Server error' }, { status: 500 });
  }
}
