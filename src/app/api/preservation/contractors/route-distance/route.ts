import { NextRequest, NextResponse } from 'next/server';
import { getAuthUser } from '@/lib/auth';
import { fetchRoadDistancesMatrix, fetchRoadRoute } from '@/lib/geocoding';

export async function POST(request: NextRequest) {
  const user = await getAuthUser(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const isHodOrManager = user.role === 'SUPER_ADMIN' || user.role === 'HOD' || user.role === 'MANAGER' || user.role === 'BDO_MANAGER';
  const isCro = user.role === 'CRO';

  if (!isHodOrManager && !isCro) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  try {
    const body = await request.json();
    const origin = body.origin as { lat: number; lng: number } | undefined;
    const destinations = body.destinations as Array<{ id: number; lat: number; lng: number }> | undefined;
    const selectedCrewId = body.selectedCrewId as number | undefined;
    const skipMatrix = Boolean(body.skipMatrix);

    if (!origin || typeof origin.lat !== 'number' || typeof origin.lng !== 'number') {
      return NextResponse.json({ error: 'Valid origin coordinates { lat, lng } are required' }, { status: 400 });
    }

    if (!Array.isArray(destinations) || destinations.length === 0) {
      return NextResponse.json({ success: true, matrix: {}, selectedRoute: null });
    }

    // 1. Fetch batch road matrix for all crews (unless caller only wants a specific route)
    const matrix = skipMatrix
      ? {}
      : await fetchRoadDistancesMatrix(origin.lat, origin.lng, destinations);

    // 2. Fetch full turn-by-turn highway road route geometry for selected crew
    let selectedRoute: {
      roadDistanceMiles: number;
      durationMinutes: number;
      durationFormatted: string;
      routeCoordinates: [number, number][];
      summary?: string;
      provider?: string;
    } | null = null;

    const targetCrew = selectedCrewId
      ? destinations.find((d) => d.id === selectedCrewId)
      : destinations[0];

    if (targetCrew) {
      selectedRoute = await fetchRoadRoute(origin.lat, origin.lng, targetCrew.lat, targetCrew.lng);
    }

    return NextResponse.json({
      success: true,
      matrix,
      selectedRoute,
      provider: selectedRoute?.provider || 'google-routes',
    });
  } catch (err: any) {
    console.error('Road routing error:', err);
    return NextResponse.json({ error: err.message || 'Routing failed' }, { status: 500 });
  }
}
