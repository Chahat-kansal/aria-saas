export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 30

import { createServerSupabaseClient } from '@/lib/supabase-server'
import { NextResponse } from 'next/server'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import Anthropic from '@anthropic-ai/sdk'
import { parseLLMJsonOr } from '@/lib/ai-json'
import { z } from 'zod'
import { validateBody } from '@/lib/api/validate'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { computeSlowDay } from '@/lib/aria/slow-day'
import { SLOW_DAY_NOT_ENOUGH_DATA } from '@/lib/aria/slow-day-rank'
import { allowedChannels, capabilityFacts, filterSlowDayIdeas, type SlowDayCapabilities } from '@/lib/aria/slow-day-offers'
import { AU_ENGLISH_LINE } from '@/lib/aria/au-english'

// M21 — which business, and the name of the slow day to write promo ideas for. The handler keeps its own messages.
const SlowDayBody = z.object({
  business_id: z.string().nullish(),
  slow_day: z.string().nullish(),
}).passthrough()

const anthropic = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY })

async function _POST(req: Request) {
  const supabase = createServerSupabaseClient()
  const { data: { user }, error } = await supabase.auth.getUser()
  if (error || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const parsed = await validateBody(req, SlowDayBody)
  if ('error' in parsed) return parsed.error
  const { business_id, slow_day } = parsed.data
  if (!business_id || !slow_day) return NextResponse.json({ error: 'business_id and slow_day required' }, { status: 400 })

  const { data: biz, error: bizErr } = await supabase.from('businesses').select('name,industry,city,suburb,timezone,loyalty_enabled').eq('id', business_id).eq('user_id', user.id).maybeSingle()
  if (bizErr) return NextResponse.json({ error: bizErr.message }, { status: 500 })
  if (!biz) return NextResponse.json({ error: 'Not found' }, { status: 404 })

  // FIX-ROUND-3A Phase 1 — no ideas without a real slow day. The page used to call this on load for
  // a weekday it had labelled "slowest" from all-zero data; the server now re-derives the slow day
  // from the canonical computation and answers honestly when there is not enough history.
  const slowDayResult = await computeSlowDay(business_id, biz.timezone ?? null)
  if (!slowDayResult) {
    return NextResponse.json({ ideas: [], insufficient_data: true, message: SLOW_DAY_NOT_ENOUGH_DATA })
  }
  const wanted = String(slow_day).toLowerCase()
  const day = slowDayResult.all.find(d => d.name.toLowerCase() === wanted || d.name.slice(0, 3).toLowerCase() === wanted.slice(0, 3))
    ?? slowDayResult.slowest

  const [productsRes, loyaltyRes, smsRes, emailRes] = await Promise.all([
    supabaseAdmin.from('pos_products').select('name,price', { count: 'exact' })
      .eq('business_id', business_id).eq('is_active', true)
      .order('price', { ascending: false }).limit(10),
    supabaseAdmin.from('pos_customers').select('id', { count: 'exact', head: true })
      .eq('business_id', business_id).is('deleted_at', null).gt('loyalty_points', 0),
    supabaseAdmin.from('pos_customers').select('id', { count: 'exact', head: true })
      .eq('business_id', business_id).is('deleted_at', null).eq('sms_consent', true).not('phone', 'is', null),
    supabaseAdmin.from('pos_customers').select('id', { count: 'exact', head: true })
      .eq('business_id', business_id).is('deleted_at', null).eq('email_consent', true).not('email', 'is', null),
  ])
  const readErr = productsRes.error ?? loyaltyRes.error ?? smsRes.error ?? emailRes.error
  if (readErr) return NextResponse.json({ error: readErr.message }, { status: 500 })

  const caps: SlowDayCapabilities = {
    loyalty: !!biz.loyalty_enabled && (loyaltyRes.count ?? 0) > 0,
    smsAudience: smsRes.count ?? 0,
    emailAudience: emailRes.count ?? 0,
    products: productsRes.count ?? 0,
  }
  const topProducts = productsRes.data ?? []
  const place = biz.suburb || biz.city || 'Australia'
  const baseline = {
    slow_day: day.name,
    slow_day_avg: Math.round(day.avgRev * 100) / 100,
    overall_daily_avg: Math.round(slowDayResult.overallDailyAvg * 100) / 100,
    weeks_of_history: day.calendarDays,
  }

  const prompt = `You are a marketing expert for Australian small businesses.
${AU_ENGLISH_LINE}

Business: ${biz.name} (${biz.industry ?? 'retail'}) in ${place}
Slow day to boost: ${day.name} — averages A$${baseline.slow_day_avg.toFixed(2)} vs A$${baseline.overall_daily_avg.toFixed(2)} across all trading days (last ${slowDayResult.all.reduce((n, d) => n + d.calendarDays, 0)} trading days).
Top products: ${topProducts.length ? topProducts.map(p => p.name + ' A$' + p.price).join(', ') : 'none listed yet'}

What this business has:
${capabilityFacts(caps)}

Generate 3 specific promotional ideas to increase trade on ${day.name}. Each idea must be realistic and actionable for a small ${biz.industry ?? 'retail'} business, and must only use the channels and mechanics listed above.

Return ONLY a JSON array:
[{
  "title": "short promotion name",
  "description": "Why this could work and how to run it",
  "discount": "the offer, e.g. a % off or a bundle",
  "channel": one of ${allowedChannels(caps).map(c => '"' + c + '"').join(' or ')},
  "message_template": "Ready to send SMS/social message under 160 chars"
}]`

  try {
    const resp = await anthropic.messages.create({
      model: 'claude-haiku-4-5-20251001',
      max_tokens: 1500,
      messages: [{ role: 'user', content: prompt }],
    })
    const text = ((resp.content[0] as { type: string; text: string }).text ?? '').trim()
    const raw = parseLLMJsonOr<unknown[]>(text, [], 'slow-day', 'array')
    const ideas = filterSlowDayIdeas(raw, caps)
    return NextResponse.json({ ideas, baseline, insufficient_data: false })
  } catch (e: unknown) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 })
  }
}

export const POST = withErrorCapture('aria/slow-day', _POST)
