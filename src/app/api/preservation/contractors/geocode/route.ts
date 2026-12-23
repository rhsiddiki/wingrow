import { NextRequest, NextResponse } from 'next/server';
import { getAuthUser } from '@/lib/auth';
import {
  getPreservationContractors,
  getPreservationContractorById,
  updatePreservationContractor,
  getCroAssignedLlcIds,
} from '@/lib/db';
import { geocodeAddress, getGoogleMapsBrowserKey } from '@/lib/geocoding';

export async function GET(request: NextRequest) {
  const user = await getAuthUser(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const isHodOrManager =
    user.role === 'SUPER_ADMIN' ||
    user.role === 'HOD' ||
    user.role === 'MANAGER' ||
    user.role === 'BDO_MANAGER';
  if (!isHodOrManager && user.role !== 'CRO') {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  return NextResponse.json({
    mapsApiKey: getGoogleMapsBrowserKey() || null,
  });
}

export async function POST(request: NextRequest) {
  const user = await getAuthUser(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  // Only HOD, Manager, Super Admin, and CRO can access Preservation crew tools
  const isHodOrManager =
    user.role === 'SUPER_ADMIN' ||
    user.role === 'HOD' ||
    user.role === 'MANAGER' ||
    user.role === 'BDO_MANAGER';
  const isCro = user.role === 'CRO';

  if (!isHodOrManager && !isCro) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  try {
    const body = await request.json();
    const action = typeof body.action === 'string' ? body.action.trim() : '';

    // Mode 1: Re-geocode a single crew by contractor_id
    if (action === 'regeocode_one') {
      const contractorId = Number(body.contractor_id);
      if (!contractorId || isNaN(contractorId)) {
        return NextResponse.json({ error: 'Valid contractor_id is required' }, { status: 400 });
      }

      const existing = getPreservationContractorById(contractorId);
      if (!existing) {
        return NextResponse.json({ error: 'Contractor not found' }, { status: 404 });
      }

      if (!isHodOrManager) {
        const assignedLlcIds = getCroAssignedLlcIds(user.id);
        if (!assignedLlcIds.includes(existing.llc_id)) {
          return NextResponse.json(
            { error: 'Forbidden: You do not have permission to re-geocode crews for this LLC' },
            { status: 403 }
          );
        }
      }

      const addr = (existing.address || '').trim();
      if (!addr) {
        return NextResponse.json(
          { error: 'Contractor does not have an address set' },
          { status: 400 }
        );
      }

      const result = await geocodeAddress(addr);
      if (!result) {
        updatePreservationContractor(contractorId, { latitude: null, longitude: null });
        return NextResponse.json(
          {
            error: `Could not resolve coordinates for "${addr}". Coordinates cleared; please verify the address.`,
          },
          { status: 404 }
        );
      }

      updatePreservationContractor(contractorId, {
        latitude: result.lat,
        longitude: result.lng,
      });

      return NextResponse.json({
        success: true,
        contractor_id: contractorId,
        address: addr,
        lat: result.lat,
        lng: result.lng,
        displayName: result.displayName,
        precision: result.precision,
        provider: result.provider,
      });
    }

    // Mode 2: Re-geocode all matching crews (scoped by CRO LLCs & optional llc_id)
    if (action === 'regeocode_all') {
      const requestedLlcId =
        body.llc_id !== undefined && body.llc_id !== null && body.llc_id !== 'all'
          ? Number(body.llc_id)
          : null;

      if (requestedLlcId !== null && isNaN(requestedLlcId)) {
        return NextResponse.json({ error: 'Invalid llc_id' }, { status: 400 });
      }

      let allowedLlcIds: number[] | null = null;
      if (!isHodOrManager) {
        allowedLlcIds = getCroAssignedLlcIds(user.id);
        if (requestedLlcId !== null && !allowedLlcIds.includes(requestedLlcId)) {
          return NextResponse.json(
            { error: 'Forbidden: You do not have permission to re-geocode crews for this LLC' },
            { status: 403 }
          );
        }
      }

      const crews = getPreservationContractors({
        allowedLlcIds,
        filterLlcId: requestedLlcId,
      });

      const withAddress = crews.filter((c) => Boolean((c.address || '').trim()));
      let updatedCount = 0;
      let failedCount = 0;
      const details: Array<{
        id: number;
        name: string;
        llc_id: number;
        address: string;
        status: 'updated' | 'failed';
        lat?: number;
        lng?: number;
        precision?: string;
        provider?: string;
      }> = [];

      for (let i = 0; i < withAddress.length; i++) {
        const crew = withAddress[i];
        const addr = (crew.address || '').trim();
        const result = await geocodeAddress(addr);

        if (result) {
          updatePreservationContractor(crew.id, {
            latitude: result.lat,
            longitude: result.lng,
          });
          updatedCount++;
          details.push({
            id: crew.id,
            name: crew.name,
            llc_id: crew.llc_id,
            address: addr,
            status: 'updated',
            lat: result.lat,
            lng: result.lng,
            precision: result.precision,
            provider: result.provider,
          });
        } else {
          updatePreservationContractor(crew.id, {
            latitude: null,
            longitude: null,
          });
          failedCount++;
          details.push({
            id: crew.id,
            name: crew.name,
            llc_id: crew.llc_id,
            address: addr,
            status: 'failed',
          });
        }

        // Polite pause between geocoding calls (shorter for Google Geocoding API)
        if (i < withAddress.length - 1) {
          await new Promise((resolve) =>
            setTimeout(resolve, result?.provider === 'google-geocoding' ? 40 : 150)
          );
        }
      }

      return NextResponse.json({
        success: true,
        total: withAddress.length,
        updatedCount,
        failedCount,
        details,
      });
    }

    // Mode 3 (Default): Single address lookup for proximity target search
    const address = (body.address || '').trim();

    if (!address) {
      return NextResponse.json({ error: 'Address is required for geocoding' }, { status: 400 });
    }

    const result = await geocodeAddress(address);
    if (!result) {
      return NextResponse.json(
        { error: 'Could not resolve location for the specified address. Please check the street, city, state, or ZIP.' },
        { status: 404 }
      );
    }

    return NextResponse.json({
      success: true,
      address,
      lat: result.lat,
      lng: result.lng,
      displayName: result.displayName,
      precision: result.precision,
      provider: result.provider,
    });
  } catch (err: any) {
    console.error('Geocoding error:', err);
    return NextResponse.json({ error: err.message || 'Geocoding failed' }, { status: 500 });
  }
}
