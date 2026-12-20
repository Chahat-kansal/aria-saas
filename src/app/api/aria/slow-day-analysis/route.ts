export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

import { createServerSupabaseClient } from '@/lib/supabase-server';
import { NextResponse } from 'next/server';
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { computeSlowDay } from '@/lib/aria/slow-day'
import { SLOW_DAY_NOT_ENOUGH_DATA } from '@/lib/aria/slow-day-rank'
import { z } from 'zod'
import { validateQuery } from '@/lib/api/validate'

// M21 B6 — the query keys this route reads (all optional strings, unknown keys kept).
const RouteQuery = z.object({ business_id: z.string().optional() }).passthrough()

async function _GET(req: Request) {
  const supabase = createServerSupabaseClient();
  const { data: { user }, error } = await supabase.auth.getUser();
  if (error || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const qp = validateQuery(req, RouteQuery)
  if ('error' in qp) return qp.error
  const searchParams = qp.params
  const business_id = searchParams.get('business_id');
  if (!business_id) return NextResponse.json({ error: 'business_id required' }, { status: 400 });

  const { data: biz, error: bizErr } = await supabase.from('businesses').select('id, data_source, timezone').eq('id', business_id).eq('user_id', user.id).maybeSingle();
  if (bizErr) return NextResponse.json({ error: bizErr.message }, { status: 500 });
  if (!biz) return NextResponse.json({ error: 'Not found' }, { status: 404 });

  // FIX-ROUND-3A — bucket weekdays in the venue's own timezone.
  const slowDayResult = await computeSlowDay(business_id, (biz as { timezone?: string | null }).timezone ?? null)
  if (!slowDayResult) {
    return NextResponse.json({ days: [], insufficient_data: true, message: SLOW_DAY_NOT_ENOUGH_DATA });
  }

  const overallAvgCents = Math.round(slowDayResult.overallDailyAvg * 100)
  const days = slowDayResult.all.map(d => {
    const avg = Math.round(d.avgRev * 100)
    const pct = overallAvgCents > 0 ? Math.round((avg / overallAvgCents) * 100) : 100
    return { day: d.name, avg, pct, calendar_days: d.calendarDays }
  })

  // FIX-ROUND-3A — additive: the overall daily average (cents) so a page can show the slow day
  // against a real baseline instead of an invented uplift.
  return NextResponse.json({ days, insufficient_data: false, overall_daily_avg: overallAvgCents });
}

export const GET = withErrorCapture('aria/slow-day-analysis', _GET)
