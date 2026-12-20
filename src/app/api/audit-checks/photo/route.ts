export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

import { NextResponse } from 'next/server';
import { createServerSupabaseClient } from '@/lib/supabase-server';
import { supabaseAdmin } from '@/lib/supabase-admin';
import { withErrorCapture } from '@/lib/api/with-error-capture';
import { resolveOwnerBusinessId } from '@/lib/community/resolveOwnerBusinessId';
import { z } from 'zod'
import { validateForm, zFormFile, zFormText } from '@/lib/api/validate'

// M21 B6 — the multipart fields this route reads. Unknown fields are kept.
const RouteForm = z.object({ audit_id: zFormText.optional(), item_id: zFormText.optional(), photo: zFormFile.optional() }).passthrough()

// FIX-SAFETY-1 P8 — authorisation. Both handlers used to accept ANY audit_id from ANY signed-in user:
// POST attached a photo to another business's audit, GET listed another business's audit photos.
// An audit is a pos_shift_audits row; it must belong to the caller's own business (the canonical
// owner resolver the canon rail uses). Otherwise the answer is 404 — not 403 — so ids cannot be probed.
// The check runs BEFORE the upload, so a refused request no longer leaves a stored file behind.
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function auditBelongsToCaller(
  supabase: ReturnType<typeof createServerSupabaseClient>,
  userId: string,
  auditId: string,
): Promise<'yes' | 'no' | 'error'> {
  if (!UUID_RE.test(auditId)) return 'no';
  const bid = await resolveOwnerBusinessId(supabase, userId);
  if (!bid) return 'no';
  const { data, error } = await supabaseAdmin.from('pos_shift_audits')
    .select('id').eq('id', auditId).eq('business_id', bid).limit(1).maybeSingle();
  if (error) { console.error('[audit photo] ownership read failed:', error.message); return 'error'; }
  return data ? 'yes' : 'no';
}
const AUDIT_NOT_FOUND = () => NextResponse.json({ error: 'Audit not found' }, { status: 404 });

async function _POST(req: Request) {
  const supabase = createServerSupabaseClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const fp = await validateForm(req, RouteForm)
  if ('error' in fp) return fp.error
  const formData = fp.form
  const audit_id = formData.get('audit_id') as string | null;
  const item_id = formData.get('item_id') as string | null;
  const file = formData.get('photo') as File | null;
  if (!audit_id || !file) return NextResponse.json({ error: 'audit_id and photo required' }, { status: 400 });
  const owned = await auditBelongsToCaller(supabase, user.id, audit_id);
  if (owned === 'error') return NextResponse.json({ error: 'Could not check the audit' }, { status: 500 });
  if (owned === 'no') return AUDIT_NOT_FOUND();

  let photo_url: string | null = null;
  if (process.env.BLOB_READ_WRITE_TOKEN) {
    try {
      const { put } = await import('@vercel/blob');
      const filename = `audits/${audit_id}/${Date.now()}-${file.name}`;
      const blob = await put(filename, file, { access: 'public', contentType: file.type });
      photo_url = blob.url;
    } catch (e) {
      console.error('[audit photo] blob upload failed:', (e as Error).message);
      return NextResponse.json({ error: 'upload failed' }, { status: 500 });
    }
  } else {
    return NextResponse.json({ error: 'BLOB_READ_WRITE_TOKEN not configured' }, { status: 500 });
  }

  const { data, error } = await supabaseAdmin.from('audit_item_photos').insert({
    audit_id, item_id, photo_url,
  }).select().single();
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  return NextResponse.json({ photo: data });
}

async function _GET(req: Request) {
  const supabase = createServerSupabaseClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const audit_id = new URL(req.url).searchParams.get('audit_id');
  if (!audit_id) return NextResponse.json({ photos: [] });
  const owned = await auditBelongsToCaller(supabase, user.id, audit_id);
  if (owned === 'error') return NextResponse.json({ error: 'Could not check the audit' }, { status: 500 });
  if (owned === 'no') return AUDIT_NOT_FOUND();
  const { data, error } = await supabaseAdmin.from('audit_item_photos')
    .select('id, item_id, photo_url, uploaded_at').eq('audit_id', audit_id);
  if (error) return NextResponse.json({ error: 'Could not read photos' }, { status: 500 });
  return NextResponse.json({ photos: data ?? [] });
}

export const POST = withErrorCapture('audit-checks/photo', _POST);
export const GET = withErrorCapture('audit-checks/photo', _GET);
