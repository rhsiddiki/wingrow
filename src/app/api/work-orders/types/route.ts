import { NextRequest, NextResponse } from 'next/server';
import { WORK_ORDER_TYPES, isSeasonalWorkType } from '@/lib/workOrderTypes';

// GET /api/work-orders/types
// Public/Unrestricted API: can be used by any user and any third-party app to query available WO types.
export async function GET(request: NextRequest) {
  const typesWithMeta = WORK_ORDER_TYPES.map(name => ({
    name,
    seasonal: isSeasonalWorkType(name),
  }));

  return NextResponse.json({
    success: true,
    count: WORK_ORDER_TYPES.length,
    types: WORK_ORDER_TYPES,
    details: typesWithMeta,
  });
}
