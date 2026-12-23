import { NextRequest, NextResponse } from 'next/server';
import { getAuthUser, isAdmin } from '@/lib/auth';
import {
  getDb,
  getPreservationContractors,
  getPreservationContractorById,
  addPreservationContractor,
  getCroAssignedLlcIds
} from '@/lib/db';
import { writeFile, mkdir } from 'fs/promises';
import path from 'path';
import { geocodeAddress } from '@/lib/geocoding';
import { createNotification } from '@/lib/notifications';

export async function GET(request: NextRequest) {
  const user = await getAuthUser(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  // Only HOD, Manager, Super Admin, and CRO can access Preservation Contractors & Crews
  const isHodOrManager = user.role === 'SUPER_ADMIN' || user.role === 'HOD' || user.role === 'MANAGER' || user.role === 'BDO_MANAGER';
  const isCro = user.role === 'CRO';

  if (!isHodOrManager && !isCro) {
    return NextResponse.json({
      error: 'Forbidden: Only HOD, Managers, and CROs can access Preservation Contractors and Crews'
    }, { status: 403 });
  }

  const url = new URL(request.url);
  const filterLlcId = url.searchParams.get('llc_id') ? Number(url.searchParams.get('llc_id')) : null;
  const search = url.searchParams.get('search') || null;
  const status = url.searchParams.get('status') || null;

  // LLC Scope Isolation:
  // - HOD and Manager can see ALL Preservation contractors across all LLCs.
  // - CRO can ONLY see contractors bound to LLCs assigned to them.
  let allowedLlcIds: number[] | null = null;
  if (!isHodOrManager) {
    allowedLlcIds = getCroAssignedLlcIds(user.id);
    if (filterLlcId && !allowedLlcIds.includes(filterLlcId)) {
      // If CRO is querying an LLC not assigned to them, return empty array
      return NextResponse.json({ contractors: [], allowedLlcIds, isHodOrManager: false });
    }
  }

  try {
    const contractors = getPreservationContractors({
      allowedLlcIds,
      filterLlcId,
      search,
      status
    });

    return NextResponse.json({
      contractors,
      allowedLlcIds,
      isHodOrManager
    });
  } catch (err: any) {
    console.error('Failed to get preservation contractors:', err);
    return NextResponse.json({ error: err.message || 'Failed to fetch contractors' }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  const user = await getAuthUser(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const isHodOrManager = user.role === 'SUPER_ADMIN' || user.role === 'HOD' || user.role === 'MANAGER' || user.role === 'BDO_MANAGER';
  const isCro = user.role === 'CRO';

  if (!isHodOrManager && !isCro) {
    return NextResponse.json({
      error: 'Forbidden: Only HOD, Managers, and CROs can onboard Preservation Contractors & Crews'
    }, { status: 403 });
  }

  try {
    const formData = await request.formData();
    const name = (formData.get('name') as string || '').trim();
    const phone = (formData.get('phone') as string || '').trim();
    const address = (formData.get('address') as string || '').trim();
    const llcId = Number(formData.get('llc_id'));
    const status = (formData.get('status') as string || 'Active').trim();
    const notes = (formData.get('notes') as string || '').trim();
    const vendorPacketFile = formData.get('vendor_packet') as File | null;

    if (!name) {
      return NextResponse.json({ error: 'Contractor / Crew name is required' }, { status: 400 });
    }

    if (!llcId || isNaN(llcId)) {
      return NextResponse.json({ error: 'LLC Entity is required. Contractors/crews must be bound to an LLC.' }, { status: 400 });
    }

    const db = getDb();
    // Validate target LLC
    const targetLlc = db.prepare('SELECT id, name, department, team_id FROM llcs WHERE id = ?').get(llcId) as any;
    if (!targetLlc) {
      return NextResponse.json({ error: 'Selected LLC not found' }, { status: 404 });
    }

    // Preservation department verification
    if (targetLlc.department && targetLlc.department !== 'PRESERVATION') {
      return NextResponse.json({
        error: `LLC "${targetLlc.name}" belongs to ${targetLlc.department}. This onboarding is strictly for Preservation.`
      }, { status: 400 });
    }

    // CRO Scoping: CRO can only onboard contractors for their assigned LLCs
    if (!isHodOrManager) {
      const assignedLlcIds = getCroAssignedLlcIds(user.id);
      if (!assignedLlcIds.includes(llcId)) {
        return NextResponse.json({
          error: 'Forbidden: You can only onboard contractors and crews for an LLC assigned to you.'
        }, { status: 403 });
      }
    }

    // Optional Vendor Packet PDF upload
    let vendorPacketUrl: string | null = null;
    let vendorPacketName: string | null = null;
    let vendorPacketSize: number | null = null;
    let vendorPacketUploadedAt: string | null = null;

    if (vendorPacketFile && vendorPacketFile.size > 0) {
      const originalName = vendorPacketFile.name || 'vendor_packet.pdf';
      const ext = path.extname(originalName).toLowerCase();
      const mimeType = vendorPacketFile.type.toLowerCase();

      const allowedExts = ['.pdf', '.doc', '.docx'];
      if (!allowedExts.includes(ext) && mimeType !== 'application/pdf') {
        return NextResponse.json({
          error: 'Invalid file format for Vendor Packet Agreement. Please upload a PDF document (.pdf) or Word document (.doc, .docx).'
        }, { status: 400 });
      }

      if (vendorPacketFile.size > 50 * 1024 * 1024) {
        return NextResponse.json({ error: 'Vendor packet file size exceeds 50MB limit.' }, { status: 400 });
      }

      const bytes = await vendorPacketFile.arrayBuffer();
      const buffer = Buffer.from(bytes);

      const cleanBaseName = path.basename(originalName, ext).replace(/[^a-zA-Z0-9_-]/g, '_').substring(0, 35);
      const uniqueFilename = `crew_packet_${llcId}_${Date.now()}_${cleanBaseName}${ext || '.pdf'}`;

      const uploadDir = path.join(process.cwd(), 'public', 'uploads', 'vendor_packets');
      await mkdir(uploadDir, { recursive: true });

      const filePath = path.join(uploadDir, uniqueFilename);
      await writeFile(filePath, buffer);

      vendorPacketUrl = `/uploads/vendor_packets/${uniqueFilename}`;
      vendorPacketName = originalName;
      vendorPacketSize = vendorPacketFile.size;
      const now = new Date(Date.now() - 5 * 3600 * 1000).toISOString().replace('T', ' ').slice(0, 19);
      vendorPacketUploadedAt = now;
    }

    // Geocode address if provided
    let latitude: number | null = null;
    let longitude: number | null = null;
    let geocodingWarning: string | undefined;

    if (formData.has('latitude') && formData.get('latitude')) {
      const parsedLat = Number(formData.get('latitude'));
      if (Number.isFinite(parsedLat)) latitude = parsedLat;
    }
    if (formData.has('longitude') && formData.get('longitude')) {
      const parsedLng = Number(formData.get('longitude'));
      if (Number.isFinite(parsedLng)) longitude = parsedLng;
    }
    if (address && (latitude === null || longitude === null)) {
      try {
        const geo = await geocodeAddress(address);
        if (geo) {
          latitude = geo.lat;
          longitude = geo.lng;
        } else {
          geocodingWarning = 'Crew saved, but address could not be pinned on the map. Please verify the street, city, state, and ZIP.';
        }
      } catch (e) {
        console.warn('Geocoding on onboard failed:', e);
        geocodingWarning = 'Crew saved, but geocoding service could not pin this address right now.';
      }
    }

    const contractorId = addPreservationContractor({
      llc_id: llcId,
      name,
      phone: phone || null,
      address: address || null,
      latitude,
      longitude,
      vendor_packet_url: vendorPacketUrl,
      vendor_packet_name: vendorPacketName,
      vendor_packet_size: vendorPacketSize,
      vendor_packet_uploaded_at: vendorPacketUploadedAt,
      status: status || (vendorPacketUrl ? 'Active' : 'Pending Packet'),
      notes: notes || null,
      created_by_id: user.id,
      created_by_name: user.name
    });

    const created = getPreservationContractorById(contractorId);

    createNotification({
      department: 'PRESERVATION',
      category: 'contractor',
      severity: 'info',
      title: `New Crew Onboarded — ${name}`,
      message: `${user.name} onboarded Preservation contractor/crew "${name}" (${status || (vendorPacketUrl ? 'Active' : 'Pending Packet')}) [${targetLlc.name}].`,
      link: '/preservation/contractors',
      entity_type: 'preservation_contractor',
      entity_id: Number(contractorId),
      entity_ref: name,
      actor_id: user.id,
      actor_name: user.name,
    });

    return NextResponse.json({
      success: true,
      contractor: created,
      geocodingWarning,
      message: `Contractor/Crew "${name}" successfully onboarded for ${targetLlc.name}`
    }, { status: 201 });
  } catch (err: any) {
    console.error('Contractor onboarding error:', err);
    return NextResponse.json({ error: err.message || 'Failed to onboard contractor' }, { status: 500 });
  }
}
