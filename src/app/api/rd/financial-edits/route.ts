import { NextRequest, NextResponse } from 'next/server';
import { getAuthUser } from '@/lib/auth';
import { getDb } from '@/lib/db';
import { FinancialEditError, getFinancialEditWorkOrder, isClosedFinancialWorkOrder, listFinancialEdits, requestFinancialEdit, reviewFinancialEdit } from '@/lib/rdFinancialEdits';

function positiveId(value: unknown) {
  if ((typeof value !== 'number' && typeof value !== 'string') || !/^\d+$/.test(String(value))) throw new FinancialEditError('A valid ID is required.', 400);
  const id = Number(value);
  if (!Number.isSafeInteger(id) || id <= 0) throw new FinancialEditError('A valid ID is required.', 400);
  return id;
}

function failure(error: unknown) {
  if (error instanceof FinancialEditError) return NextResponse.json({ error: error.message }, { status: error.status });
  if (error instanceof SyntaxError) return NextResponse.json({ error: 'Invalid JSON body.' }, { status: 400 });
  console.error('Residential financial correction failed:', error);
  return NextResponse.json({ error: 'Unable to process financial correction.' }, { status: 500 });
}

export async function GET(request: NextRequest) {
  const user = await getAuthUser(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  try {
    const woParam = request.nextUrl.searchParams.get('wo_id');
    const woId = woParam === null ? undefined : positiveId(woParam);
    const status = request.nextUrl.searchParams.get('status') || (woId ? 'ALL' : 'PENDING');
    const db = getDb();
    const requests = listFinancialEdits(db, user, woId, status);
    const wo = woId ? getFinancialEditWorkOrder(db, user, woId) : null;
    return NextResponse.json({ requests, workOrder: wo, isClosed: wo ? isClosedFinancialWorkOrder(wo) : null });
  } catch (error) { return failure(error); }
}

export async function POST(request: NextRequest) {
  const user = await getAuthUser(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  try {
    const body = await request.json();
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw new FinancialEditError('Invalid request body.', 400);
    const db = getDb();
    if (body.action === 'request') {
      const id = requestFinancialEdit(db, user, positiveId(body.wo_id), body);
      return NextResponse.json({ success: true, id }, { status: 201 });
    }
    if (['approve', 'reject', 'cancel'].includes(body.action)) {
      const status = reviewFinancialEdit(db, user, positiveId(body.request_id), body.action, body.review_notes);
      return NextResponse.json({ success: true, status });
    }
    throw new FinancialEditError('Invalid action.', 400);
  } catch (error) { return failure(error); }
}
