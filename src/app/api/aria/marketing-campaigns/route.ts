export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 300

import { allRows } from '@/lib/pos/read-all'
import { noted } from '@/lib/db/saved'
import { NextResponse } from 'next/server'
import { sendSMS } from '@/lib/clicksend'
import { createServerSupabaseClient } from '@/lib/supabase-server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { guardOutput } from '@/lib/aria/ground-guard'
import { chunks, firstName, notConfirmed, previewOf, smsAudience, stopsAll, textMany, SEND_MS, type Person } from '@/lib/marketing/reach'
import Anthropic from '@anthropic-ai/sdk'

async function getBid(supabase: ReturnType<typeof createServerSupabaseClient>, userId: string): Promise<string | null> {
  const { data: active } = await supabase.from('user_active_business').select('business_id').eq('user_id', userId).maybeSingle()
  if (active?.business_id) return active.business_id as string
  const { data } = await supabase.from('businesses').select('id').eq('user_id', userId).eq('is_active', true).limit(1).maybeSingle()
  return data?.id ?? null
}

async function _GET(req: Request) {
  const supabase = createServerSupabaseClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const bid = await getBid(supabase, user.id)
  if (!bid) return NextResponse.json({ campaigns: [] })
  const { data } = await supabase.from('pos_marketing_campaigns').select('*').eq('business_id', bid).order('created_at', { ascending: false })
  return NextResponse.json({ campaigns: data ?? [] })
}

async function _POST(req: Request) {
  const supabase = createServerSupabaseClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const bid = await getBid(supabase, user.id)
  if (!bid) return NextResponse.json({ error: 'No business' }, { status: 400 })

  const body = await req.json() as { action?: string; campaign_type?: string; channel?: string; name?: string; message_template?: string; campaign_id?: string; customer_ids?: string[]; discount_pct?: number; preview?: boolean; confirm_count?: number; carry_on?: boolean }

  if (body.action === 'generate_message') {
    const { data: biz } = await supabaseAdmin.from('businesses').select('name,industry').eq('id', bid).maybeSingle()
    // FAB-FIX-2 — the owner's discount_pct is grounded (their chosen offer); real menu prices are the only
    // dollar figures allowed. The customer-facing SMS is guarded for fabricated prices before return.
    const { data: priceRows } = await supabaseAdmin.from('pos_products')
      .select('name, price').eq('business_id', bid).eq('is_active', true).order('price', { ascending: false }).limit(40)
    const realPrices = (priceRows ?? []).map(p => Number(p.price)).filter(n => Number.isFinite(n) && n > 0)
    const menu = (priceRows ?? []).slice(0, 12).map(p => `${p.name} A$${Number(p.price).toFixed(2)}`).join(', ')
    const anthropic = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY })
    const msg = await anthropic.messages.create({
      model: 'claude-haiku-4-5-20251001', max_tokens: 200,
      system: 'Write a short friendly marketing SMS for an Australian small business. Max 160 chars. Include "Reply STOP to opt out." Do not invent any dollar price — only use prices provided. Return ONLY the message.',
      messages: [{ role: 'user', content: 'Campaign: ' + (body.campaign_type ?? 'winback') + ', Business: ' + (biz?.name ?? '') + ' (' + (biz?.industry ?? '') + '), Discount: ' + (body.discount_pct ?? 0) + '%' + (menu ? '. Real prices you may reference: ' + menu : '. No prices on file — state no dollar price.') }],
    })
    const raw = msg.content[0].type === 'text' ? msg.content[0].text.trim() : ''
    const guarded = await guardOutput(raw, realPrices, { mode: 'redact', ignorePercent: true, businessId: bid, surface: 'marketing-campaigns:generate_message' })
    return NextResponse.json({ message: guarded.text })
  }

  if (body.action === 'send_campaign') {
    if (!body.campaign_id) return NextResponse.json({ error: 'campaign_id required' }, { status: 400 })
    const { data: campaign } = await supabaseAdmin.from('pos_marketing_campaigns').select('*').eq('id', body.campaign_id).eq('business_id', bid).maybeSingle()
    if (!campaign) return NextResponse.json({ error: 'Campaign not found' }, { status: 404 })

    const camp = campaign as { id: string; campaign_type: string; channel: string; message_template: string | null; last_run_at: string | null }
    if (camp.channel === 'email') return NextResponse.json({ error: 'This campaign is email only, and email campaigns cannot be sent from here yet. Nothing was sent' }, { status: 400 })
    const until = Date.now() + SEND_MS, say = (p: Person) => (camp.message_template ?? '').replace('{name}', firstName(p.name))
    if (!body.carry_on) {
      const { people, left_out } = await smsAudience(bid, body.customer_ids?.length ? { ids: body.customer_ids }
        : camp.campaign_type === 'winback' ? { lastVisitBefore: new Date(Date.now() - 90 * 86400_000).toISOString() }
        : camp.campaign_type === 'new_customer' ? { createdSince: new Date(Date.now() - 30 * 86400_000).toISOString() } : {})
      if (body.preview) return previewOf(people, left_out, say)
      const no = notConfirmed(body.confirm_count, people.length)
      if (no) return no
      // The claim: a second tap finds last_run_at changed and sends nothing.
      const mark = supabaseAdmin.from('pos_marketing_campaigns').update({ last_run_at: new Date().toISOString() }).eq('id', camp.id)
      const { data: mine, error: claimErr } = await (camp.last_run_at ? mark.eq('last_run_at', camp.last_run_at) : mark.is('last_run_at', null)).select('id')
      if (claimErr) return NextResponse.json({ error: claimErr.message }, { status: 500 })
      if (!mine?.length) return NextResponse.json({ error: 'This campaign is already being sent' }, { status: 409 })
      // People left from an earlier run that stopped are not part of this number.
      const { error: oldErr } = await supabaseAdmin.from('pos_campaign_sends').update({ send_status: 'failed', error_msg: 'replaced by a later send' }).eq('campaign_id', camp.id).eq('send_status', 'pending')
      if (oldErr) return NextResponse.json({ error: oldErr.message }, { status: 500 })
      for (const some of chunks(people)) {
        const { error: qErr } = await supabaseAdmin.from('pos_campaign_sends').insert(some.map(p => ({ campaign_id: camp.id, business_id: bid, customer_id: p.id, customer_name: p.name, customer_phone: p.phone, message_sent: say(p), channel: 'sms', send_status: 'pending' })))
        if (qErr) {
          noted(await supabaseAdmin.from('pos_campaign_sends').update({ send_status: 'failed', error_msg: 'not queued' }).eq('campaign_id', camp.id).eq('send_status', 'pending'), 'pos_campaign_sends update')
          return NextResponse.json({ error: 'The list could not be saved, so nothing was sent: ' + qErr.message }, { status: 500 })
        }
      }
    }
    const { data: waiting, error: waitErr } = await allRows(supabaseAdmin.from('pos_campaign_sends').select('id, customer_id, customer_phone, message_sent').eq('campaign_id', camp.id).eq('business_id', bid).eq('send_status', 'pending').order('id'))
    if (waitErr) return NextResponse.json({ error: waitErr.message }, { status: 500 })
    const rows = (waiting ?? []) as Array<{ id: string; customer_id: string; customer_phone: string; message_sent: string }>
    const set = async (id: string, v: { send_status: string; sent_at?: string; error_msg?: string | null }) => noted(await supabaseAdmin.from('pos_campaign_sends').update(v).eq('id', id), 'pos_campaign_sends update')
    const run = await textMany(rows, async row => {
      const { data: mine, error: claimErr } = await supabaseAdmin.from('pos_campaign_sends').update({ send_status: 'sending' }).eq('id', row.id).eq('send_status', 'pending').select('id')
      if (claimErr) { console.error('[marketing-campaigns] could not mark a person, so stopped before texting them:', claimErr.message); return 'stop' }
      if (!mine?.length) return 'skip'
      const r = await sendSMS(row.customer_phone, row.message_sent, { category: 'marketing', businessId: bid, customerId: row.customer_id })
      if (stopsAll(r.error)) { await set(row.id, { send_status: 'pending' }); return 'stop' }
      await set(row.id, r.ok ? { send_status: 'sent', sent_at: new Date().toISOString() } : { send_status: 'failed', error_msg: (r.error ?? 'sms_error').slice(0, 200) })
      return r.ok ? 'sent' : 'failed'
    }, until)
    const { count, error: countErr } = await supabaseAdmin.from('pos_campaign_sends').select('id', { count: 'exact', head: true }).eq('campaign_id', camp.id).eq('send_status', 'sent')
    if (countErr) console.error('[marketing-campaigns] sent, but not counted:', countErr.message)
    else noted(await supabaseAdmin.from('pos_marketing_campaigns').update({ sent_count: count ?? 0 }).eq('id', camp.id), 'pos_marketing_campaigns update')
    return NextResponse.json({ ok: true, sent: run.sent, failed: run.failed, left: run.left, more: run.left > 0 && !run.stopped, stopped: run.stopped, sent_count: run.sent, total_customers: rows.length })
  }

  // Default: create campaign
  const { data: campaign, error } = await supabaseAdmin.from('pos_marketing_campaigns').insert({
    business_id: bid, name: body.name ?? ((body.campaign_type ?? 'manual') + ' campaign'),
    campaign_type: body.campaign_type ?? 'manual', channel: body.channel ?? 'sms',
    message_template: body.message_template ?? '', discount_pct: body.discount_pct ?? null,
    is_active: true, is_automated: false,
  }).select().single()
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ campaign, ok: true }, { status: 201 })
}

export const GET = withErrorCapture('aria/marketing-campaigns', _GET)
export const POST = withErrorCapture('aria/marketing-campaigns', _POST)
