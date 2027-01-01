export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 300

import { NextResponse } from 'next/server'
import { sendSMS } from '@/lib/clicksend'
import { createServerSupabaseClient } from '@/lib/supabase-server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { applyTemplate } from '@/lib/winback-templates'
import { allRows } from '@/lib/pos/read-all'
import { noted } from '@/lib/db/saved'
import { chunks, firstName, notConfirmed, previewOf, smsAudience, stopsAll, textMany, SEND_MS, type Person } from '@/lib/marketing/reach'
import { z } from 'zod'
import { validateOptionalBody, zFlag, zNumeric } from '@/lib/api/validate'

// M21 — a win-back campaign as the wizard sends it. The handler keeps its own 'Missing required fields'.
const WinbackLaunchBody = z.object({
  name: z.string().nullish(),
  target_segment: z.string().nullish(),
  channel: z.string().nullish(),
  message_template: z.string().nullish(),
  offer_type: z.string().nullish(),
  offer_value_cents: zNumeric.nullish(),
  send_now: zFlag.nullish(),
  scheduled_at: z.string().nullish(),
  business_id: z.string().nullish(),
  // REACH-1 — show the number first, send it back with the send, and carry on a long list.
  preview: zFlag.nullish(), confirm_count: zNumeric.nullish(), carry_on: zFlag.nullish(), campaign_id: z.string().nullish(), after: z.string().nullish(),
}).passthrough()

async function _POST(req: Request) {
  const supabase = createServerSupabaseClient()
  const { data: { user }, error: authErr } = await supabase.auth.getUser()
  if (authErr || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const parsed = await validateOptionalBody(req, WinbackLaunchBody)
  if ('error' in parsed) return parsed.error
  const body = parsed.data
  const { name, target_segment, channel, message_template, offer_type, offer_value_cents, send_now, scheduled_at, business_id } = body
  if (!business_id || !target_segment || !channel || !message_template) {
    return NextResponse.json({ error: 'Missing required fields' }, { status: 400 })
  }

  const { data: biz } = await supabase.from('businesses').select('id,name').eq('id', business_id).eq('user_id', user.id).single()
  if (!biz) return NextResponse.json({ error: 'Not found' }, { status: 404 })

  const until = Date.now() + SEND_MS
  const say = (template: string) => (p: Person) => applyTemplate(template, {
    first_name: firstName(p.name, 'there'), days_since_visit: String(p.days_since_visit ?? 'a while'), business_name: String((biz as Record<string, unknown>).name),
  })

  /** Texts everyone written down for this campaign who has not been texted. contacted_at is the claim. */
  const sendAll = async (campaignId: string, template: string) => {
    let q = supabaseAdmin.from('customer_winback_recipients').select('id, customer_id').eq('campaign_id', campaignId).is('contacted_at', null)
    if (body.after) q = q.gt('id', body.after)
    const { data: waiting, error: waitErr } = await allRows(q.order('id'))
    if (waitErr) return NextResponse.json({ error: waitErr.message, campaign_id: campaignId }, { status: 500 })
    const rows = (waiting ?? []) as Array<{ id: string; customer_id: string }>
    const now = new Map((rows.length ? (await smsAudience(business_id, { ids: rows.map(r => r.customer_id) })).people : []).map(p => [p.id, p])), text = say(template)
    const run = await textMany(rows, async row => {
      const p = now.get(row.customer_id)
      if (!p) return 'failed'
      const { data: mine, error: claimErr } = await supabaseAdmin.from('customer_winback_recipients').update({ contacted_at: new Date().toISOString() }).eq('id', row.id).is('contacted_at', null).select('id')
      if (claimErr) { console.error('[winback] could not mark a person, so stopped before texting them:', claimErr.message); return 'stop' }
      if (!mine?.length) return 'skip'
      const r = await sendSMS(p.phone, text(p), { category: 'marketing', businessId: business_id, customerId: p.id })
      if (r.ok) return 'sent'
      noted(await supabaseAdmin.from('customer_winback_recipients').update({ contacted_at: null }).eq('id', row.id), 'customer_winback_recipients update')
      return stopsAll(r.error) ? 'stop' : 'failed'
    }, until)
    const { count, error: countErr } = await supabaseAdmin.from('customer_winback_recipients').select('id', { count: 'exact', head: true }).eq('campaign_id', campaignId).not('contacted_at', 'is', null)
    if (countErr) console.error('[winback] sent, but not counted:', countErr.message)
    noted(await supabaseAdmin.from('customer_winback_campaigns').update({ ...(countErr ? {} : { sent_count: count ?? 0 }), ...(run.left ? {} : { sent_at: new Date().toISOString(), status: 'sent' }) }).eq('id', campaignId), 'customer_winback_campaigns update')
    return NextResponse.json({ ok: true, campaign_id: campaignId, sent: run.sent, failed: run.failed, left: run.left, more: run.left > 0 && !run.stopped, stopped: run.stopped,
      after: run.reached ? rows[run.reached - 1].id : body.after ?? null, sent_count: count ?? 0, recipients_count: rows.length })
  }

  if (body.carry_on) {
    const { data: started, error: startedErr } = await supabaseAdmin.from('customer_winback_campaigns').select('id, message_template, status').eq('id', body.campaign_id ?? '').eq('business_id', business_id).maybeSingle()
    if (startedErr) return NextResponse.json({ error: startedErr.message }, { status: 500 })
    if (!started || started.status !== 'active') return NextResponse.json({ error: 'There is nothing left to send for this campaign' }, { status: 409 })
    return sendAll(started.id as string, String(started.message_template))
  }

  const texting = !!send_now && channel === 'sms'
  let ids: string[]
  if (texting || (body.preview && channel === 'sms')) {
    const { people, left_out } = await smsAudience(business_id, { segment: target_segment })
    if (body.preview) return previewOf(people, left_out, say(message_template))
    const no = notConfirmed(body.confirm_count, people.length)
    if (no) return no
    ids = people.map(p => p.id)
  } else {
    const { data: customers, error: custErr } = await allRows(supabaseAdmin
      .from('pos_customers')
      .select('id')
      .eq('business_id', business_id)
      .eq('segment', target_segment)
      .eq('marketing_consent', true).order('id'))
    if (custErr) return NextResponse.json({ error: custErr.message }, { status: 500 })
    ids = (customers ?? []).map(c => c.id as string)
    if (!ids.length) return NextResponse.json({ error: 'No eligible customers in this segment' }, { status: 400 })
  }

  const { data: campaign, error: campErr } = await supabaseAdmin.from('customer_winback_campaigns').insert({
    business_id, name: name || `${target_segment} winback ${new Date().toLocaleDateString('en-AU')}`,
    target_segment, channel, message_template, offer_type: offer_type ?? null, offer_value_cents: offer_value_cents ?? null,
    // Only a text campaign goes out. An email one was marked "sent" here with nobody emailed.
    status: texting ? 'active' : 'scheduled', scheduled_at: scheduled_at ?? null,
  }).select('id').single()

  if (campErr || !campaign) return NextResponse.json({ error: campErr?.message ?? 'Campaign create failed' }, { status: 500 })

  for (const some of chunks(ids)) {
    const { error: recErr } = await supabaseAdmin.from('customer_winback_recipients').insert(some.map(customer_id => ({ campaign_id: campaign.id, customer_id })))
    if (recErr) {
      noted(await supabaseAdmin.from('customer_winback_campaigns').update({ status: 'failed' }).eq('id', campaign.id), 'customer_winback_campaigns update')
      return NextResponse.json({ error: 'The list could not be saved, so nothing was sent: ' + recErr.message }, { status: 500 })
    }
  }
  if (texting) return sendAll(campaign.id as string, message_template)
  return NextResponse.json({ ok: true, campaign_id: campaign.id, sent_count: 0, recipients_count: ids.length, saved_only: true })
}

export const POST = withErrorCapture('customers/winback/launch', _POST)
