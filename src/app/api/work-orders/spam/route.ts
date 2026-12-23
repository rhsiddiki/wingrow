import { NextRequest, NextResponse } from 'next/server';
import { getAuthUser } from '@/lib/auth';
import { getDb } from '@/lib/db';
import { enqueueWorkOrderSpam, extractBestEffortWoFields } from '@/lib/spamQueue';

const ALLOWED_ROLES = new Set(['SUPER_ADMIN', 'HOD', 'MANAGER', 'BDO_MANAGER', 'CRO']);

export async function GET(request: NextRequest) {
  const user = await getAuthUser(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  if (!ALLOWED_ROLES.has(user.role)) {
    return NextResponse.json({ error: 'Forbidden: Only Preservation management or CRO can view the Spam queue' }, { status: 403 });
  }
  if (user.role !== 'SUPER_ADMIN' && user.department && user.department !== 'PRESERVATION') {
    return NextResponse.json({ error: 'Spam / Failed Imports queue is available for Preservation only' }, { status: 403 });
  }

  const db = getDb();
  const { searchParams } = new URL(request.url);
  const countOnly = ['1', 'true'].includes((searchParams.get('count_only') || '').toLowerCase());

  const countsRow = db
    .prepare(
      `SELECT
        SUM(CASE WHEN status = 'SPAM' THEN 1 ELSE 0 END) as spam,
        SUM(CASE WHEN status = 'IMPORTED' THEN 1 ELSE 0 END) as imported,
        SUM(CASE WHEN status = 'DISMISSED' THEN 1 ELSE 0 END) as dismissed,
        COUNT(*) as total
       FROM wo_spam_queue
       WHERE department = 'PRESERVATION'`
    )
    .get() as { spam: number | null; imported: number | null; dismissed: number | null; total: number | null };

  const counts = {
    spam: countsRow?.spam || 0,
    imported: countsRow?.imported || 0,
    dismissed: countsRow?.dismissed || 0,
    total: countsRow?.total || 0,
  };

  if (countOnly) {
    return NextResponse.json({ counts });
  }

  const statusParam = (searchParams.get('status') || 'SPAM').toUpperCase();
  const sourceParam = (searchParams.get('source') || '').trim().toUpperCase();
  const search = (searchParams.get('search') || '').trim();

  const conditions: string[] = [`q.department = 'PRESERVATION'`];
  const params: any[] = [];

  if (statusParam && statusParam !== 'ALL') {
    conditions.push(`q.status = ?`);
    params.push(statusParam);
  }
  if (sourceParam && sourceParam !== 'ALL') {
    conditions.push(`q.source = ?`);
    params.push(sourceParam);
  }
  if (search) {
    conditions.push(`(
      LOWER(COALESCE(q.parsed_wo_number, '')) LIKE ?
      OR LOWER(COALESCE(q.parsed_address, '')) LIKE ?
      OR LOWER(COALESCE(q.parsed_client_name, '')) LIKE ?
      OR LOWER(COALESCE(q.parsed_llc_name, '')) LIKE ?
      OR LOWER(COALESCE(q.sender, '')) LIKE ?
      OR LOWER(COALESCE(q.failure_reason, '')) LIKE ?
      OR LOWER(COALESCE(q.raw_message, '')) LIKE ?
    )`);
    const like = `%${search.toLowerCase()}%`;
    params.push(like, like, like, like, like, like, like);
  }

  const items = db
    .prepare(
      `SELECT q.*,
              wo.wo_number as imported_wo_number,
              wo.status as imported_wo_status,
              u.name as reviewed_by_name
       FROM wo_spam_queue q
       LEFT JOIN work_orders wo ON q.imported_wo_id = wo.id
       LEFT JOIN users u ON q.reviewed_by_id = u.id
       WHERE ${conditions.join(' AND ')}
       ORDER BY q.id DESC`
    )
    .all(...params);

  return NextResponse.json({ items, counts });
}

export async function POST(request: NextRequest) {
  const user = await getAuthUser(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  if (!ALLOWED_ROLES.has(user.role)) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  const db = getDb();
  const body = await request.json();
  const rawMessage = String(body.raw_message || '').trim();
  const failureReason = String(body.failure_reason || 'Manually quarantined dispatch').trim();

  if (!rawMessage) {
    return NextResponse.json({ error: 'raw_message is required' }, { status: 400 });
  }

  const extracted = extractBestEffortWoFields(rawMessage);
  const res = enqueueWorkOrderSpam(db, {
    department: 'PRESERVATION',
    source: body.source || 'MANUAL',
    sender: body.sender || user.name,
    sender_email: body.sender_email || user.email,
    raw_message: extracted.cleanText || rawMessage,
    raw_payload: body.raw_payload ? String(body.raw_payload) : null,
    failure_reason: failureReason,
    parsed_wo_number: body.parsed_wo_number ?? extracted.parsed_wo_number,
    parsed_address: body.parsed_address ?? extracted.parsed_address,
    parsed_client_name: body.parsed_client_name ?? extracted.parsed_client_name,
    parsed_llc_name: body.parsed_llc_name ?? extracted.parsed_llc_name,
    parsed_work_type: body.parsed_work_type ?? extracted.parsed_work_type,
    parsed_invoice_amount: body.parsed_invoice_amount !== undefined ? body.parsed_invoice_amount : extracted.parsed_invoice_amount,
    parsed_ppw: body.parsed_ppw ?? extracted.parsed_ppw,
    parsed_ppw_date: body.parsed_ppw_date ?? extracted.parsed_ppw_date,
    parsed_due_date: body.parsed_due_date ?? extracted.parsed_due_date,
    parsed_priority: body.parsed_priority ?? extracted.parsed_priority,
  });

  return NextResponse.json({ success: true, id: res.id, deduplicated: res.deduplicated }, { status: 201 });
}
