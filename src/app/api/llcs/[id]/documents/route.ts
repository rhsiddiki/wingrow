import { NextRequest, NextResponse } from 'next/server';
import { getAuthUser, isAdmin } from '@/lib/auth';
import { getDb, getLlcDocuments, addLlcDocument, deleteLlcDocument } from '@/lib/db';
import { writeFile, mkdir, unlink } from 'fs/promises';
import path from 'path';
import { createNotification } from '@/lib/notifications';

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const user = await getAuthUser(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const { id } = await params;
  const llcId = Number(id);
  if (!llcId) return NextResponse.json({ error: 'Invalid LLC ID' }, { status: 400 });

  try {
    const documents = getLlcDocuments(llcId);
    return NextResponse.json({ documents });
  } catch (err: any) {
    console.error('Failed to get LLC documents:', err);
    return NextResponse.json({ error: err.message || 'Failed to fetch LLC documents' }, { status: 500 });
  }
}

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const user = await getAuthUser(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  // Only Admin, HOD, Manager, and CRO/Accounts can manage LLC compliance documents
  if (!isAdmin(user.role) && user.role !== 'CRO' && user.role !== 'ACCOUNTS') {
    return NextResponse.json({ error: 'Permission denied. Only managers, CROs, and accounts can upload LLC compliance documents.' }, { status: 403 });
  }

  const { id } = await params;
  const llcId = Number(id);
  if (!llcId) return NextResponse.json({ error: 'Invalid LLC ID' }, { status: 400 });

  try {
    const formData = await request.formData();
    const file = formData.get('file') as File | null;
    const title = (formData.get('title') as string || '').trim();
    const documentType = (formData.get('document_type') as string || 'Other').trim();
    const notes = (formData.get('notes') as string || '').trim();

    if (!file) {
      return NextResponse.json({ error: 'No document file provided' }, { status: 400 });
    }

    if (!title) {
      return NextResponse.json({ error: 'Document title is required' }, { status: 400 });
    }

    const mimeType = file.type.toLowerCase();
    const originalName = file.name || 'document';
    const ext = path.extname(originalName).toLowerCase();

    const allowedExtensions = [
      '.pdf', '.doc', '.docx', '.xls', '.xlsx', '.csv',
      '.png', '.jpg', '.jpeg', '.webp', '.zip', '.txt'
    ];

    if (!allowedExtensions.includes(ext) && !mimeType.startsWith('image/') && mimeType !== 'application/pdf') {
      return NextResponse.json({
        error: `Invalid file format (${ext}). Supported compliance formats: PDF, Word (.doc, .docx), Excel (.xls, .xlsx, .csv), Images (.jpg, .png, .webp), and ZIP archives.`
      }, { status: 400 });
    }

    // Maximum 50MB compliance package limit
    if (file.size > 50 * 1024 * 1024) {
      return NextResponse.json({ error: 'File size exceeds maximum allowed limit (50MB)' }, { status: 400 });
    }

    const bytes = await file.arrayBuffer();
    const buffer = Buffer.from(bytes);

    const safeExt = ext || '.pdf';
    const cleanBaseName = path.basename(originalName, ext).replace(/[^a-zA-Z0-9_-]/g, '_').substring(0, 40);
    const uniqueFilename = `llc_${llcId}_${Date.now()}_${cleanBaseName}${safeExt}`;

    const uploadDir = path.join(process.cwd(), 'public', 'uploads', 'llc_documents');
    await mkdir(uploadDir, { recursive: true });

    const filePath = path.join(uploadDir, uniqueFilename);
    await writeFile(filePath, buffer);

    const fileUrl = `/uploads/llc_documents/${uniqueFilename}`;

    const docId = addLlcDocument({
      llc_id: llcId,
      title,
      document_type: documentType,
      file_name: originalName,
      file_url: fileUrl,
      file_size: file.size,
      mime_type: mimeType || 'application/octet-stream',
      uploaded_by_id: user.id,
      uploaded_by_name: user.name,
      notes: notes || null,
    });

    const d = getDb();
    const createdDoc = d.prepare('SELECT * FROM llc_documents WHERE id = ?').get(docId);
    const llcMeta = d.prepare('SELECT name, department FROM llcs WHERE id = ?').get(llcId) as { name: string; department?: string } | undefined;

    createNotification({
      department: llcMeta?.department || 'PRESERVATION',
      category: 'admin',
      severity: 'info',
      title: `LLC Compliance Document Uploaded — ${llcMeta?.name || `LLC #${llcId}`}`,
      message: `${user.name} uploaded ${documentType} document "${title}" (${originalName}).`,
      link: '/admin/llcs',
      entity_type: 'llc_document',
      entity_id: Number(docId),
      entity_ref: title,
      actor_id: user.id,
      actor_name: user.name,
    });

    return NextResponse.json({
      success: true,
      document: createdDoc,
      message: `Document "${title}" uploaded successfully for LLC #${llcId}`
    });
  } catch (err: any) {
    console.error('LLC document upload error:', err);
    return NextResponse.json({ error: err.message || 'Failed to upload LLC compliance document' }, { status: 500 });
  }
}

export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const user = await getAuthUser(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  if (!isAdmin(user.role) && user.role !== 'ACCOUNTS') {
    return NextResponse.json({ error: 'Permission denied. Only administrators and compliance managers can delete documents.' }, { status: 403 });
  }

  const { id } = await params;
  const llcId = Number(id);
  if (!llcId) return NextResponse.json({ error: 'Invalid LLC ID' }, { status: 400 });

  const { searchParams } = new URL(request.url);
  const docIdParam = searchParams.get('document_id');
  const docId = Number(docIdParam);

  if (!docId) {
    return NextResponse.json({ error: 'document_id query parameter is required' }, { status: 400 });
  }

  try {
    const deleted = deleteLlcDocument(docId);
    if (!deleted) {
      return NextResponse.json({ error: 'Document not found' }, { status: 404 });
    }

    // Try deleting physical file
    if (deleted.file_url && deleted.file_url.startsWith('/uploads/llc_documents/')) {
      const diskPath = path.join(process.cwd(), 'public', deleted.file_url);
      unlink(diskPath).catch(() => {});
    }

    const d = getDb();
    const llcMeta = d.prepare('SELECT name, department FROM llcs WHERE id = ?').get(llcId) as { name: string; department?: string } | undefined;
    createNotification({
      department: llcMeta?.department || 'PRESERVATION',
      category: 'admin',
      severity: 'warning',
      title: `LLC Compliance Document Deleted — ${llcMeta?.name || `LLC #${llcId}`}`,
      message: `${user.name} deleted compliance document "${deleted.title}".`,
      link: '/admin/llcs',
      entity_type: 'llc_document',
      entity_id: docId,
      entity_ref: deleted.title,
      actor_id: user.id,
      actor_name: user.name,
    });

    return NextResponse.json({
      success: true,
      message: `Document "${deleted.title}" deleted successfully`
    });
  } catch (err: any) {
    console.error('Failed to delete LLC document:', err);
    return NextResponse.json({ error: err.message || 'Failed to delete LLC document' }, { status: 500 });
  }
}
