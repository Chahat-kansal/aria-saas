import { createServerSupabaseClient } from '@/lib/supabase-server';
import { put } from '@vercel/blob';
import { NextResponse } from 'next/server';
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { storePrivateFile } from '@/lib/storage/private-files'
import { z } from 'zod'
import { validateForm, zFormFile, zFormText } from '@/lib/api/validate'

// M21 B6 — the multipart fields this route reads. Unknown fields are kept.
const RouteForm = z.object({ file: zFormFile.optional(), client_id: zFormText.optional(), document_type: zFormText.optional(), expiry_date: zFormText.optional() }).passthrough()

async function _POST(req: Request) {
  const supabase = createServerSupabaseClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  try {
    const fp = await validateForm(req, RouteForm)
    if ('error' in fp) return fp.error
    const form = fp.form
    const file = form.get('file') as File | null;
    const clientId = form.get('client_id') as string;
    const documentType = (form.get('document_type') as string) || 'other';
    const expiryDate = form.get('expiry_date') as string | null;

    if (!file) return NextResponse.json({ error: 'No file provided' }, { status: 400 });
    if (!clientId) return NextResponse.json({ error: 'No client_id provided' }, { status: 400 });

    const blobToken = process.env.BLOB_READ_WRITE_TOKEN;
    let fileUrl: string | null = null;

    // FIX-SAFETY-1 P3 — visa documents (passports, visas, identity papers) are private: the bytes go
    // to the private `reports` bucket under this agent's own user id, and file_url holds an
    // owner-checked app path. A file type the bucket does not allow yet keeps the previous
    // public-blob behaviour so the upload is not lost (RULE 0); widening the bucket is PARKED.
    const stored = await storePrivateFile({
      area: 'visa-docs',
      scope: { kind: 'user', id: user.id },
      fileName: clientId + '-' + Date.now() + '-' + file.name,
      body: file,
      contentType: file.type,
    });
    if (stored.ok) {
      fileUrl = stored.appPath;
    } else if (stored.reason === 'upload_failed') {
      console.error('[visa/upload] private upload failed:', stored.message);
      return NextResponse.json({ error: 'Upload failed' }, { status: 500 });
    } else if (blobToken && blobToken !== 'vercel_blob_rw_your-token') {
      console.warn('[visa/upload] PARKED type stays public until the private bucket allows it:', stored.message);
      const blob = await put(
        `visa-docs/${user.id}/${clientId}/${Date.now()}-${file.name}`,
        file,
        { access: 'public', token: blobToken }
      );
      fileUrl = blob.url;
    }

    const { data: doc, error } = await supabase.from('visa_documents').insert({
      agent_id: user.id,
      client_id: clientId,
      document_name: file.name,
      document_type: documentType,
      file_url: fileUrl,
      file_size: file.size,
      expiry_date: expiryDate || null,
      verified: false,
    }).select().single();

    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    return NextResponse.json({ document: doc });
  } catch (e: any) {
    return NextResponse.json({ error: e.message }, { status: 500 });
  }
}

export const POST = withErrorCapture('visa/upload', _POST)
