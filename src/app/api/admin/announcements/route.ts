export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

import { createServerSupabaseClient } from '@/lib/supabase-server';
import { getAdminClient, logAdminAction, isAdminEmail } from '@/lib/admin';
import { NextResponse } from 'next/server';
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { z } from 'zod'
import { validateBody, zFlag } from '@/lib/api/validate'

// LIVE-REPAIR-3 B7 — POST and PATCH used to write the raw body, so a request could set id,
// created_at or created_by. The writable list is the announcements columns from
// src/types/database.types.ts minus id, created_at and created_by (set by the handler), so every
// non-protected column stays writable (RULE 0). Other keys are accepted and not written.
const ANNOUNCEMENT_FIELDS = [
  'cta_href', 'cta_label', 'expires_at', 'is_active', 'message', 'show_to_industries',
  'show_to_plans', 'title', 'type',
] as const
const ANNOUNCEMENT_CREATE_FIELDS = ANNOUNCEMENT_FIELDS
const ANNOUNCEMENT_PATCH_FIELDS = ANNOUNCEMENT_FIELDS
const AnnouncementCreateBody = z.object({
  title: z.string().nullish(),
  message: z.string().nullish(),
  type: z.string().nullish(),
  show_to_plans: z.array(z.string()).nullish(),
  show_to_industries: z.array(z.string()).nullish(),
  cta_label: z.string().nullish(),
  cta_href: z.string().nullish(),
  expires_at: z.string().nullish(),
  is_active: zFlag.nullish(),
}).passthrough()
const AnnouncementPatchBody = AnnouncementCreateBody

async function _GET() {
  const supabase = createServerSupabaseClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user || !isAdminEmail(user.email)) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });

  const db = getAdminClient();
  const { data, error } = await db.from('announcements').select('*').order('created_at', { ascending: false });
  if (error) {
    if (error.code === '42P01') return NextResponse.json({ announcements: [] });
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
  return NextResponse.json({ announcements: data ?? [] });
}

async function _POST(req: Request) {
  const supabase = createServerSupabaseClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user || !isAdminEmail(user.email)) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });

  const parsed = await validateBody(req, AnnouncementCreateBody);
  if ('error' in parsed) return parsed.error;
  const raw = parsed.data as Record<string, unknown>;
  const body: Record<string, unknown> = {};
  for (const k of ANNOUNCEMENT_CREATE_FIELDS) if (k in raw) body[k] = raw[k];
  const db = getAdminClient();
  const { data, error } = await db.from('announcements').insert({ ...body, created_by: user.email }).select().single();
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  await logAdminAction({ admin_email: user.email!, action: 'create_announcement', target_type: 'announcement', target_id: data.id, details: { title: body.title } });
  return NextResponse.json({ announcement: data });
}

async function _PATCH(req: Request) {
  const supabase = createServerSupabaseClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user || !isAdminEmail(user.email)) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });

  const { searchParams } = new URL(req.url);
  const id = searchParams.get('id');
  if (!id) return NextResponse.json({ error: 'id required' }, { status: 400 });

  const parsed = await validateBody(req, AnnouncementPatchBody);
  if ('error' in parsed) return parsed.error;
  const raw = parsed.data as Record<string, unknown>;
  const body: Record<string, unknown> = {};
  for (const k of ANNOUNCEMENT_PATCH_FIELDS) if (k in raw) body[k] = raw[k];
  const db = getAdminClient();
  const { data, error } = await db.from('announcements').update(body).eq('id', id).select().single();
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ announcement: data });
}

async function _DELETE(req: Request) {
  const supabase = createServerSupabaseClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user || !isAdminEmail(user.email)) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });

  const { searchParams } = new URL(req.url);
  const id = searchParams.get('id');
  if (!id) return NextResponse.json({ error: 'id required' }, { status: 400 });

  const db = getAdminClient();
  const { error } = await db.from('announcements').delete().eq('id', id);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true });
}

export const GET = withErrorCapture('admin/announcements', _GET)
export const POST = withErrorCapture('admin/announcements', _POST)
export const PATCH = withErrorCapture('admin/announcements', _PATCH)
export const DELETE = withErrorCapture('admin/announcements', _DELETE)
