export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 300

import { GROSS_STATUSES } from '@/lib/pos/revenue'
import { allRows } from '@/lib/pos/read-all'
import { createServerSupabaseClient } from '@/lib/supabase-server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { NextResponse } from 'next/server'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { sendSMS } from '@/lib/clicksend'
import { firstName, notConfirmed, previewOf, smsAudience, stopsAll, textMany, SEND_MS, type Person } from '@/lib/marketing/reach'
import { z } from 'zod'
import { validateBody, validateQuery, zFlag, zNumeric } from '@/lib/api/validate'

// M21 B6 — the query keys this route reads (all optional strings, unknown keys kept).
const RouteQuery = z.object({ business_id: z.string().optional() }).passthrough()

// M21 — which business to run the NPS survey for. The handler keeps its own 'business_id required'.
const SendNpsBody = z.object({
  business_id: z.string().nullish(),
  // REACH-1 — show the number first, send it back with the send, and carry on a long list.
  preview: zFlag.nullish(), confirm_count: zNumeric.nullish(), carry_on: zFlag.nullish(), after: z.string().nullish(),
}).passthrough()

/** The words that mark a survey text in the send log. */
const ASK = 'How likely are you to recommend'

async function getBid(supabase: ReturnType<typeof createServerSupabaseClient>, userId: string): Promise<string | null> {
  const { data: a } = await supabase.from('user_active_business').select('business_id').eq('user_id', userId).maybeSingle()
  if (a?.business_id) return a.business_id as string
  const { data } = await supabase.from('businesses').select('id').eq('user_id', userId).eq('is_active', true).limit(1).maybeSingle()
  return data?.id ?? null
}

async function _GET(req: Request) {
  const supabase = createServerSupabaseClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const qp = validateQuery(req, RouteQuery)
  if ('error' in qp) return qp.error
  const searchParams = qp.params
  const business_id = searchParams.get('business_id') ?? await getBid(supabase, user.id)
  if (!business_id) return NextResponse.json({ score: null, total: 0 })

  const { data: biz } = await supabase.from('businesses').select('id').eq('id', business_id).eq('user_id', user.id).maybeSingle()
  if (!biz) return NextResponse.json({ error: 'Not found' }, { status: 404 })

  const thirtyDaysAgo = new Date(Date.now() - 30 * 86400_000).toISOString()
  const sixtyDaysAgo  = new Date(Date.now() - 60 * 86400_000).toISOString()

  const [allRes, prevRes] = await Promise.all([
    supabaseAdmin.from('nps_responses')
      .select('id, score, comment, responded_at, customer_id').eq('business_id', business_id)
      .order('responded_at', { ascending: false }).limit(500),
    supabaseAdmin.from('nps_responses')
      .select('score').eq('business_id', business_id)
      .gte('responded_at', sixtyDaysAgo).lt('responded_at', thirtyDaysAgo),
  ])

  const all = allRes.data ?? []
  const recent30 = all.filter(r => r.responded_at >= thirtyDaysAgo)
  const promoters  = all.filter(r => Number(r.score) >= 9).length
  const passives   = all.filter(r => Number(r.score) >= 7 && Number(r.score) <= 8).length
  const detractors = all.filter(r => Number(r.score) <= 6).length
  const total = all.length
  const npsScore = total > 0 ? Math.round(((promoters - detractors) / total) * 100) : null

  // 30-day window counts for trend
  const p30 = recent30.filter(r => Number(r.score) >= 9).length
  const pa30 = recent30.filter(r => Number(r.score) >= 7 && Number(r.score) <= 8).length
  const d30 = recent30.filter(r => Number(r.score) <= 6).length

  // Prior 30-day window for trend comparison
  const prev = prevRes.data ?? []
  const prevP  = prev.filter(r => Number(r.score) >= 9).length
  const prevPa = prev.filter(r => Number(r.score) >= 7 && Number(r.score) <= 8).length
  const prevD  = prev.filter(r => Number(r.score) <= 6).length
  const prevTotal = prev.length
  const prevScore = prevTotal > 0 ? Math.round(((prevP - prevD) / prevTotal) * 100) : null

  return NextResponse.json({
    score: npsScore,
    total,
    promoters: total > 0 ? Math.round((promoters / total) * 100) : 0,
    passives:  total > 0 ? Math.round((passives  / total) * 100) : 0,
    detractors: total > 0 ? Math.round((detractors / total) * 100) : 0,
    promoter_count: promoters,
    passive_count:  passives,
    detractor_count: detractors,
    recent_30_promoters: p30,
    recent_30_passives:  pa30,
    recent_30_detractors: d30,
    prev_score: prevScore,
    prev_total: prevTotal,
    recent: all.slice(0, 10),
  })
}

async function _POST(req: Request) {
  const supabase = createServerSupabaseClient()
  const { data: { user }, error } = await supabase.auth.getUser()
  if (error || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const parsed = await validateBody(req, SendNpsBody)
  if ('error' in parsed) return parsed.error
  const { business_id } = parsed.data
  if (!business_id) return NextResponse.json({ error: 'business_id required' }, { status: 400 })

  const { data: biz } = await supabase.from('businesses').select('id, name').eq('id', business_id).eq('user_id', user.id).single()
  if (!biz) return NextResponse.json({ error: 'Not found' }, { status: 404 })

  const ninetyDaysAgo = new Date(Date.now() - 90 * 86400_000).toISOString()
  const thirtyDaysAgo = new Date(Date.now() - 30 * 86400_000).toISOString()

  const { data: recentSales, error: salesErr } = await allRows(supabaseAdmin.from('pos_sales')
    .select('customer_id').eq('business_id', business_id)
    // M76 — people who bought: a bill still open or held is not a visit to ask about.
    .gte('created_at', thirtyDaysAgo).in('status', [...GROSS_STATUSES]).not('customer_id', 'is', null)
    .order('id'))
  if (salesErr) return NextResponse.json({ error: 'The sales could not be read, so nothing was sent' }, { status: 500 })

  const customerIds = [...new Set((recentSales ?? []).map(s => s.customer_id as string))]
  if (!customerIds.length) return NextResponse.json(parsed.data.preview ? { preview: true, count: 0 } : { sent: 0, skipped: 0 })

  // Not again within 90 days: not those who answered, and not those who were asked. Pressing the button twice used to ask everyone twice.
  const [{ people: agreed, left_out }, answered, asked] = await Promise.all([
    smsAudience(business_id, { ids: customerIds }),
    allRows(supabaseAdmin.from('nps_responses').select('customer_id').eq('business_id', business_id).gte('created_at', ninetyDaysAgo).order('id')),
    allRows(supabaseAdmin.from('sms_send_log').select('to_number').eq('business_id', business_id).eq('status', 'sent').gte('created_at', ninetyDaysAgo).like('body', `%${ASK}%`).order('id')),
  ])
  if (answered.error || asked.error) return NextResponse.json({ error: 'Who was asked lately could not be read, so nothing was sent' }, { status: 500 })
  const lately = new Set([...(answered.data ?? []).map(r => String(r.customer_id)), ...(asked.data ?? []).map(r => String(r.to_number))])
  let people = agreed.filter(p => !lately.has(p.id) && !lately.has(p.phone))
  left_out.asked_lately = agreed.length - people.length
  const say = (p: Person) => `Hi ${firstName(p.name, 'there')}! ${ASK} ${biz.name} to a friend? Reply 0-10 (10 = extremely likely) 🙏`
  if (parsed.data.preview) return previewOf(people, left_out, say)
  if (parsed.data.carry_on) {
    // Never more than the number that was agreed to.
    const after = parsed.data.after ?? ''
    people = people.filter(p => p.id > after).slice(0, Math.max(0, Number(parsed.data.confirm_count ?? 0)))
  } else {
    const no = notConfirmed(parsed.data.confirm_count, people.length)
    if (no) return no
  }
  const run = await textMany(people, async p => {
    const r = await sendSMS(p.phone, say(p), { category: 'marketing', businessId: business_id, customerId: p.id })
    return r.ok ? 'sent' : stopsAll(r.error) ? 'stop' : 'failed'
  }, Date.now() + SEND_MS)
  return NextResponse.json({ ok: true, sent: run.sent, skipped: run.failed, failed: run.failed, left: run.left, more: run.left > 0 && !run.stopped, stopped: run.stopped, after: run.reached ? people[run.reached - 1].id : parsed.data.after ?? null })
}

export const GET  = withErrorCapture('aria/nps', _GET)
export const POST = withErrorCapture('aria/nps', _POST)
