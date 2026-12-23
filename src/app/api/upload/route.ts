import { NextRequest, NextResponse } from 'next/server';
import { getAuthUser } from '@/lib/auth';
import { writeFile, mkdir } from 'fs/promises';
import path from 'path';

export async function POST(request: NextRequest) {
  const user = await getAuthUser(request);
  if (!user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const formData = await request.formData();
    const file = formData.get('file') as File | null;

    if (!file) {
      return NextResponse.json({ error: 'No file provided' }, { status: 400 });
    }

    const mimeType = file.type.toLowerCase();
    const originalName = file.name || 'receipt';
    const ext = path.extname(originalName).toLowerCase();

    const allowedExtensions = ['.pdf', '.jpg', '.jpeg', '.png', '.webp', '.gif'];
    const isAllowedExt = allowedExtensions.includes(ext);
    const isAllowedMime = mimeType === 'application/pdf' || mimeType.startsWith('image/');

    if (!isAllowedExt && !isAllowedMime) {
      return NextResponse.json({
        error: 'Invalid file format. Please upload a receipt in PDF or image format (.pdf, .jpg, .jpeg, .png, .webp).'
      }, { status: 400 });
    }

    // Max 25MB receipt size check
    if (file.size > 25 * 1024 * 1024) {
      return NextResponse.json({ error: 'File size exceeds maximum allowed limit (25MB)' }, { status: 400 });
    }

    const bytes = await file.arrayBuffer();
    const buffer = Buffer.from(bytes);

    const safeExt = ext || (mimeType === 'application/pdf' ? '.pdf' : '.jpg');
    const cleanBaseName = path.basename(originalName, ext).replace(/[^a-zA-Z0-9_-]/g, '_').substring(0, 40);
    const uniqueFilename = `receipt_${Date.now()}_${cleanBaseName}${safeExt}`;

    const uploadDir = path.join(process.cwd(), 'public', 'uploads', 'receipts');
    await mkdir(uploadDir, { recursive: true });

    const filePath = path.join(uploadDir, uniqueFilename);
    await writeFile(filePath, buffer);

    const fileUrl = `/uploads/receipts/${uniqueFilename}`;

    return NextResponse.json({
      success: true,
      url: fileUrl,
      filename: uniqueFilename,
      originalName,
      size: file.size,
      mimeType,
    });
  } catch (err: any) {
    console.error('Receipt upload error:', err);
    return NextResponse.json({ error: err.message || 'Failed to upload receipt' }, { status: 500 });
  }
}
