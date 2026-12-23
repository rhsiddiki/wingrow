import { NextRequest, NextResponse } from 'next/server';
import { getAuthUser } from '@/lib/auth';
import {
  getDb,
  getPreservationContractorById,
  updatePreservationContractor,
  deletePreservationContractor,
  getCroAssignedLlcIds
} from '@/lib/db';
import { writeFile, mkdir, unlink } from 'fs/promises';
import path from 'path';
import { geocodeAddress } from '@/lib/geocoding';
import { createNotification } from '@/lib/notifications';

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const user = await getAuthUser(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const isHodOrManager = user.role === 'SUPER_ADMIN' || user.role === 'HOD' || user.role === 'MANAGER' || user.role === 'BDO_MANAGER';
  const isCro = user.role === 'CRO';

  if (!isHodOrManager && !isCro) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  const { id } = await params;
  const contractorId = Number(id);
  if (!contractorId) return NextResponse.json({ error: 'Invalid contractor ID' }, { status: 400 });

  const contractor = getPreservationContractorById(contractorId);
  if (!contractor) {
    return NextResponse.json({ error: 'Contractor not found' }, { status: 404 });
  }

  // Check CRO permission
  if (!isHodOrManager) {
    const assignedLlcIds = getCroAssignedLlcIds(user.id);
    if (!assignedLlcIds.includes(contractor.llc_id)) {
      return NextResponse.json({ error: 'Forbidden: You do not have access to this LLC crew' }, { status: 403 });
    }
  }

  return NextResponse.json({ contractor });
}

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const user = await getAuthUser(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const isHodOrManager = user.role === 'SUPER_ADMIN' || user.role === 'HOD' || user.role === 'MANAGER' || user.role === 'BDO_MANAGER';
  const isCro = user.role === 'CRO';

  if (!isHodOrManager && !isCro) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  const { id } = await params;
  const contractorId = Number(id);
  if (!contractorId) return NextResponse.json({ error: 'Invalid contractor ID' }, { status: 400 });

  const existing = getPreservationContractorById(contractorId);
  if (!existing) {
    return NextResponse.json({ error: 'Contractor not found' }, { status: 404 });
  }

  // CRO isolation check: Can only edit if crew belongs to assigned LLC
  if (!isHodOrManager) {
    const assignedLlcIds = getCroAssignedLlcIds(user.id);
    if (!assignedLlcIds.includes(existing.llc_id)) {
      return NextResponse.json({ error: 'Forbidden: You do not have permission to edit crews for this LLC' }, { status: 403 });
    }
  }

  try {
    const contentType = request.headers.get('content-type') || '';
    let name: string | undefined;
    let phone: string | null | undefined;
    let address: string | null | undefined;
    let status: 'Active' | 'Inactive' | 'Pending Packet' | undefined;
    let notes: string | null | undefined;
    let newLlcId: number | undefined;
    let explicitLat: number | undefined;
    let explicitLng: number | undefined;
    let forceRegeocode = false;
    let removePacket = false;
    let vendorPacketFile: File | null = null;

    if (contentType.includes('multipart/form-data')) {
      const formData = await request.formData();
      if (formData.has('name')) name = (formData.get('name') as string || '').trim();
      if (formData.has('phone')) phone = (formData.get('phone') as string || '').trim() || null;
      if (formData.has('address')) address = (formData.get('address') as string || '').trim() || null;
      if (formData.has('status')) status = formData.get('status') as any;
      if (formData.has('notes')) notes = (formData.get('notes') as string || '').trim() || null;
      if (formData.has('llc_id')) newLlcId = Number(formData.get('llc_id'));
      if (formData.has('latitude') && formData.get('latitude') !== '') {
        const lat = Number(formData.get('latitude'));
        if (Number.isFinite(lat)) explicitLat = lat;
      }
      if (formData.has('longitude') && formData.get('longitude') !== '') {
        const lng = Number(formData.get('longitude'));
        if (Number.isFinite(lng)) explicitLng = lng;
      }
      if (formData.get('force_regeocode') === 'true') forceRegeocode = true;
      if (formData.get('remove_vendor_packet') === 'true') removePacket = true;
      vendorPacketFile = formData.get('vendor_packet') as File | null;
    } else {
      const body = await request.json();
      if (body.name !== undefined) name = (body.name || '').trim();
      if (body.phone !== undefined) phone = body.phone ? body.phone.trim() : null;
      if (body.address !== undefined) address = body.address ? body.address.trim() : null;
      if (body.status !== undefined) status = body.status;
      if (body.notes !== undefined) notes = body.notes ? body.notes.trim() : null;
      if (body.llc_id !== undefined) newLlcId = Number(body.llc_id);
      if (body.latitude !== undefined && body.latitude !== null && body.latitude !== '') {
        const lat = Number(body.latitude);
        if (Number.isFinite(lat)) explicitLat = lat;
      }
      if (body.longitude !== undefined && body.longitude !== null && body.longitude !== '') {
        const lng = Number(body.longitude);
        if (Number.isFinite(lng)) explicitLng = lng;
      }
      if (body.force_regeocode) forceRegeocode = true;
      if (body.remove_vendor_packet) removePacket = true;
    }

    const updates: Parameters<typeof updatePreservationContractor>[1] = {};
    let geocodingWarning: string | undefined;

    if (name !== undefined) {
      if (!name) return NextResponse.json({ error: 'Contractor / Crew name cannot be empty' }, { status: 400 });
      updates.name = name;
    }
    if (phone !== undefined) updates.phone = phone;
    if (address !== undefined) {
      updates.address = address;
    }

    const prevAddress = (existing.address || '').trim();
    const effectiveAddress = address !== undefined ? (address || '').trim() : prevAddress;
    const addressChanged = address !== undefined && effectiveAddress !== prevAddress;
    const missingExistingCoords =
      existing.latitude === null ||
      existing.latitude === undefined ||
      existing.longitude === null ||
      existing.longitude === undefined ||
      isNaN(existing.latitude) ||
      isNaN(existing.longitude);

    if (explicitLat !== undefined && explicitLng !== undefined) {
      updates.latitude = explicitLat;
      updates.longitude = explicitLng;
    } else if (address !== undefined && !effectiveAddress) {
      updates.latitude = null;
      updates.longitude = null;
    } else if (effectiveAddress && (addressChanged || forceRegeocode || (address !== undefined && missingExistingCoords))) {
      try {
        const geo = await geocodeAddress(effectiveAddress);
        if (geo) {
          updates.latitude = geo.lat;
          updates.longitude = geo.lng;
        } else {
          // Clear stale coordinates if address changed or re-geocode requested and couldn't resolve
          updates.latitude = null;
          updates.longitude = null;
          geocodingWarning = 'Contractor updated, but the new address could not be pinned on the map. Please verify street, city, state, and ZIP.';
        }
      } catch (e) {
        console.warn('Geocoding on update failed:', e);
        if (addressChanged) {
          updates.latitude = null;
          updates.longitude = null;
        }
        geocodingWarning = 'Contractor updated, but geocoding could not resolve map coordinates right now.';
      }
    }
    if (status !== undefined) updates.status = status;
    if (notes !== undefined) updates.notes = notes;

    // LLC change check (Only HOD / Manager can reassign crew to another LLC)
    if (newLlcId !== undefined && newLlcId !== existing.llc_id) {
      if (!isHodOrManager) {
        return NextResponse.json({ error: 'Forbidden: Only HOD and Managers can reassign contractor to another LLC' }, { status: 403 });
      }
      const db = getDb();
      const targetLlc = db.prepare('SELECT id, name, department FROM llcs WHERE id = ?').get(newLlcId) as any;
      if (!targetLlc) return NextResponse.json({ error: 'Target LLC not found' }, { status: 404 });
      if (targetLlc.department && targetLlc.department !== 'PRESERVATION') {
        return NextResponse.json({ error: 'Contractor can only be assigned to a Preservation LLC' }, { status: 400 });
      }
      updates.llc_id = newLlcId;
    }

    // Handle removal of existing packet
    if (removePacket && existing.vendor_packet_url) {
      if (existing.vendor_packet_url.startsWith('/uploads/vendor_packets/')) {
        const diskPath = path.join(process.cwd(), 'public', existing.vendor_packet_url);
        unlink(diskPath).catch(() => {});
      }
      updates.vendor_packet_url = null;
      updates.vendor_packet_name = null;
      updates.vendor_packet_size = 0;
      updates.vendor_packet_uploaded_at = null;
    }

    // Handle new Vendor Packet PDF upload
    if (vendorPacketFile && vendorPacketFile.size > 0) {
      const originalName = vendorPacketFile.name || 'vendor_packet.pdf';
      const ext = path.extname(originalName).toLowerCase();
      const mimeType = vendorPacketFile.type.toLowerCase();

      const allowedExts = ['.pdf', '.doc', '.docx'];
      if (!allowedExts.includes(ext) && mimeType !== 'application/pdf') {
        return NextResponse.json({
          error: 'Invalid file format. Please upload a PDF document (.pdf) or Word document (.doc, .docx).'
        }, { status: 400 });
      }

      if (vendorPacketFile.size > 50 * 1024 * 1024) {
        return NextResponse.json({ error: 'Vendor packet file size exceeds 50MB limit.' }, { status: 400 });
      }

      // Delete old file if present
      if (existing.vendor_packet_url && existing.vendor_packet_url.startsWith('/uploads/vendor_packets/')) {
        const diskPath = path.join(process.cwd(), 'public', existing.vendor_packet_url);
        unlink(diskPath).catch(() => {});
      }

      const bytes = await vendorPacketFile.arrayBuffer();
      const buffer = Buffer.from(bytes);

      const cleanBaseName = path.basename(originalName, ext).replace(/[^a-zA-Z0-9_-]/g, '_').substring(0, 35);
      const uniqueFilename = `crew_packet_${existing.llc_id}_${Date.now()}_${cleanBaseName}${ext || '.pdf'}`;

      const uploadDir = path.join(process.cwd(), 'public', 'uploads', 'vendor_packets');
      await mkdir(uploadDir, { recursive: true });

      const filePath = path.join(uploadDir, uniqueFilename);
      await writeFile(filePath, buffer);

      updates.vendor_packet_url = `/uploads/vendor_packets/${uniqueFilename}`;
      updates.vendor_packet_name = originalName;
      updates.vendor_packet_size = vendorPacketFile.size;
      const now = new Date(Date.now() - 5 * 3600 * 1000).toISOString().replace('T', ' ').slice(0, 19);
      updates.vendor_packet_uploaded_at = now;

      // If status was Pending Packet, automatically upgrade to Active unless overridden
      if (existing.status === 'Pending Packet' && !status) {
        updates.status = 'Active';
      }
    }

    updatePreservationContractor(contractorId, updates);
    const updated = getPreservationContractorById(contractorId);

    createNotification({
      department: 'PRESERVATION',
      category: 'contractor',
      severity: 'info',
      title: `Crew Updated — ${updated?.name || existing.name}`,
      message: `${user.name} updated Preservation contractor "${updated?.name || existing.name}" (Status: ${updated?.status || existing.status}).`,
      link: '/preservation/contractors',
      entity_type: 'preservation_contractor',
      entity_id: contractorId,
      entity_ref: updated?.name || existing.name,
      actor_id: user.id,
      actor_name: user.name,
    });

    return NextResponse.json({
      success: true,
      contractor: updated,
      geocodingWarning,
      message: 'Contractor updated successfully'
    });
  } catch (err: any) {
    console.error('Contractor update error:', err);
    return NextResponse.json({ error: err.message || 'Failed to update contractor' }, { status: 500 });
  }
}

export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const user = await getAuthUser(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const isHodOrManager = user.role === 'SUPER_ADMIN' || user.role === 'HOD' || user.role === 'MANAGER' || user.role === 'BDO_MANAGER';
  const isCro = user.role === 'CRO';

  if (!isHodOrManager && !isCro) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  const { id } = await params;
  const contractorId = Number(id);
  if (!contractorId) return NextResponse.json({ error: 'Invalid contractor ID' }, { status: 400 });

  const existing = getPreservationContractorById(contractorId);
  if (!existing) {
    return NextResponse.json({ error: 'Contractor not found' }, { status: 404 });
  }

  // CRO isolation check: CRO can only delete crews for their assigned LLCs
  if (!isHodOrManager) {
    const assignedLlcIds = getCroAssignedLlcIds(user.id);
    if (!assignedLlcIds.includes(existing.llc_id)) {
      return NextResponse.json({ error: 'Forbidden: You do not have permission to delete crews for this LLC' }, { status: 403 });
    }
  }

  try {
    const deleted = deletePreservationContractor(contractorId);
    if (deleted && deleted.vendor_packet_url && deleted.vendor_packet_url.startsWith('/uploads/vendor_packets/')) {
      const diskPath = path.join(process.cwd(), 'public', deleted.vendor_packet_url);
      unlink(diskPath).catch(() => {});
    }

    createNotification({
      department: 'PRESERVATION',
      category: 'contractor',
      severity: 'warning',
      title: `Crew Removed — ${existing.name}`,
      message: `${user.name} removed Preservation contractor/crew "${existing.name}".`,
      link: '/preservation/contractors',
      entity_type: 'preservation_contractor',
      entity_id: contractorId,
      entity_ref: existing.name,
      actor_id: user.id,
      actor_name: user.name,
    });

    return NextResponse.json({
      success: true,
      message: `Contractor "${existing.name}" removed successfully`
    });
  } catch (err: any) {
    console.error('Delete contractor error:', err);
    return NextResponse.json({ error: err.message || 'Failed to delete contractor' }, { status: 500 });
  }
}
