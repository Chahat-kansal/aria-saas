export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

import { NextResponse } from 'next/server';
import { createServerSupabaseClient } from '@/lib/supabase-server';
import { withErrorCapture } from '@/lib/api/with-error-capture';
import { z } from 'zod';
import { validateBody } from '@/lib/api/validate';
import { connectionsOf, NOT_CHECKED, whyItCannotGo } from '@/lib/social/can-post'
import { toAESTHourStart } from '@/lib/date-au';

// LIVE-REPAIR-3 — the CSV's date and time are the owner's wall clock in Australia/Melbourne
// (date-au's default zone), DST-aware. They used to be parsed in the SERVER's zone (UTC on Vercel),
// so "09:00" went out at 09:00 UTC — 7 or 8pm in Melbourne. A row that does not match
// YYYY-MM-DD / HH:MM keeps the old parse, exactly as before.
// M180 — and on the shop's own clock when it is not in Melbourne.
function csvLocalToUtcIso(date: string, time: string | undefined, tz?: string | null): string {
  const t = (time || '09:00').trim();
  const m = /^(\d{1,2}):(\d{2})$/.exec(t);
  if (/^\d{4}-\d{2}-\d{2}$/.test(date) && m) {
    const hh = Number(m[1]);
    const mm = Number(m[2]);
    if (hh <= 23 && mm <= 59) {
      return new Date(new Date(toAESTHourStart(date, hh, tz)).getTime() + mm * 60000).toISOString();
    }
  }
  return new Date(`${date}T${t}:00`).toISOString();
}

// M21 — the rows of a pasted schedule CSV. Rows are not typed one by one — the handler already
// drops incomplete rows itself, and one odd row must never refuse the whole upload.
const BulkScheduleBody = z.object({
  rows: z.array(z.unknown()).nullish(),
}).passthrough();

interface BulkRow { date: string; time: string; platform: string; caption: string; image_url?: string }

async function getBid(supabase: ReturnType<typeof createServerSupabaseClient>, userId: string): Promise<string | null> {
  const { data: active } = await supabase.from('user_active_business').select('business_id').eq('user_id', userId).maybeSingle();
  if (active?.business_id) return active.business_id as string;
  const { data } = await supabase.from('businesses').select('id').eq('user_id', userId).eq('is_active', true).limit(1).maybeSingle();
  return data?.id ?? null;
}

async function _POST(req: Request) {
  const supabase = createServerSupabaseClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const bid = await getBid(supabase, user.id);
  if (!bid) return NextResponse.json({ error: 'No business' }, { status: 400 });

  const parsed = await validateBody(req, BulkScheduleBody);
  if ('error' in parsed) return parsed.error;
  const rows = parsed.data.rows as BulkRow[] | null | undefined;
  if (!Array.isArray(rows) || rows.length === 0) return NextResponse.json({ error: 'rows required' }, { status: 400 });

  const { data: biz, error: bizErr } = await supabase.from('businesses').select('timezone').eq('id', bid).maybeSingle();
  if (bizErr) return NextResponse.json({ error: bizErr.message }, { status: 500 });
  const conn = await connectionsOf(supabase, bid);
  if (conn.error) return NextResponse.json({ error: NOT_CHECKED }, { status: 500 });
  const whole = rows.filter(r => r.date && r.caption && r.platform);
  const reasons = new Map<string, number>();
  const ready = whole.filter(r => {
    const platform = r.platform.toLowerCase(), why = whyItCannotGo({ platform, image_url: r.image_url }, conn.by.get(platform));
    if (why) reasons.set(why, (reasons.get(why) ?? 0) + 1);
    return !why;
  });
  // M180 — which rows were left out, and why, before anything is scheduled.
  const left_out = [...reasons].map(([why, n]) => `${n} ${n === 1 ? 'post' : 'posts'} not scheduled. ${why}`);
  if (whole.length > 0 && ready.length === 0) return NextResponse.json({ scheduled: 0, error: left_out.join(' ') });

  const inserts = ready.map(r => {
    const scheduled_at = csvLocalToUtcIso(r.date, r.time, biz?.timezone as string | null | undefined);
    return {
      business_id: bid,
      platform: r.platform.toLowerCase(),
      caption: r.caption,
      image_url: r.image_url || null,
      scheduled_for: scheduled_at,
      status: 'scheduled',
      // LIVE-REPAIR-3 D5 — the owner scheduled these himself, so they are approved; without this
      // the publisher (approval_status='approved') never picked them up.
      approval_status: 'approved',
    };
  });
  if (inserts.length === 0) return NextResponse.json({ scheduled: 0, error: 'no valid rows' });

  const { error, count } = await supabase.from('social_posts').insert(inserts, { count: 'exact' });
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  const platforms = Array.from(new Set(inserts.map(i => i.platform)));
  return NextResponse.json({ scheduled: count ?? inserts.length, platforms, ...(left_out.length ? { left_out } : {}) });
}

export const POST = withErrorCapture('social/bulk-schedule', _POST);
