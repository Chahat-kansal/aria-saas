export const dynamic = 'force-dynamic'
export const maxDuration = 300

import { noted } from '@/lib/db/saved'
import { NextResponse } from 'next/server'
import { sendSMS } from '@/lib/clicksend'
import { createServerSupabaseClient } from '@/lib/supabase-server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { allRows } from '@/lib/pos/read-all'
import { z } from 'zod'
import { validateOptionalBody, zFlag, zNumeric } from '@/lib/api/validate'
import { chunks, firstName, notConfirmed, previewOf, smsAudience, stopsAll, textMany, SEND_MS, type Person } from '@/lib/marketing/reach'

// REACH-1 — show the number first, send it back with the send, and carry on a long list.
const SendBody = z.object({ preview: zFlag.nullish(), confirm_count: zNumeric.nullish(), carry_on: zFlag.nullish() }).passthrough()

function interpolate(template: string, vars: Record<string, string>): string {
  return template.replace(/\{(\w+)\}/g, (_, key) => vars[key] ?? '')
}

async function _POST(req: Request, { params }: { params: { id: string } }) {
  const supabase = createServerSupabaseClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const { data: campaign } = await supabaseAdmin.from('campaigns').select('*').eq('id', params.id).maybeSingle()
  if (!campaign) return NextResponse.json({ error: 'Not found' }, { status: 404 })

  const { data: biz } = await supabaseAdmin.from('businesses').select('*').eq('id', (campaign as Record<string,unknown>).business_id as string).maybeSingle()
  if (!biz || (biz as Record<string,unknown>).user_id !== user.id) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })

  const c = campaign as Record<string, unknown>
  const b = biz as Record<string, unknown>

  const parsed = await validateOptionalBody(req, SendBody)
  if ('error' in parsed) return parsed.error
  const body = parsed.data
  const bid = c.business_id as string, until = Date.now() + SEND_MS

  // One send per campaign: a second tap (or a retry after a slow first one) must not text everyone again. Carrying on takes only people not texted yet.
  const carryOn = body.carry_on === true && c.status === 'active'
  if (!carryOn && (c.sent_at || c.status !== 'scheduled')) return NextResponse.json({ error: 'This campaign has already been sent' }, { status: 409 })
  if (c.channel === 'email') return NextResponse.json({ error: 'This campaign is email only, and email campaigns cannot be sent from here yet. Nothing was sent', sent: 0 }, { status: 400 })

  const say = (p: Person) => interpolate((c.message as string) ?? '', {
    first_name: firstName(p.name), business_name: (b.name as string) ?? '', days_since_visit: String(p.days_since_visit ?? ''),
    total_spend: `$${Number(p.total_spent ?? 0).toFixed(2)}`, visit_count: String(p.visit_count ?? 0),
    google_url: (b.google_business_url as string) ?? '', offer: '$10 off',
  })

  if (!carryOn) {
    // A hand-picked campaign goes to the people picked and nobody else.
    let pickedIds: string[] | undefined
    if (c.target_type === 'manual') {
      const { data: picked, error: pickErr } = await allRows(supabaseAdmin.from('campaign_recipients').select('customer_id').eq('campaign_id', params.id).order('id'))
      if (pickErr) return NextResponse.json({ error: pickErr.message }, { status: 500 })
      pickedIds = (picked ?? []).map(p => p.customer_id as string)
      if (!pickedIds.length) return NextResponse.json({ error: 'No customers were chosen for this campaign', sent: 0 }, { status: 400 })
    }
    const { people, left_out } = await smsAudience(bid, {
      ids: pickedIds,
      segment: c.target_type === 'segment' && c.target_segment ? c.target_segment as string : undefined,
      tag: c.target_type === 'tag' && c.target_tag ? c.target_tag as string : undefined,
    })
    if (body.preview) return previewOf(people, left_out, say)
    const no = notConfirmed(body.confirm_count, people.length)
    if (no) return no

    // BROKEN-WRITES-1 (B12) — 'sending' is not an allowed status; 'active' is. The filter makes this the claim:
    // if the row is no longer waiting to be sent, or cannot be marked, nobody is texted.
    const { data: claimed, error: claimErr } = await supabaseAdmin.from('campaigns').update({
      status: 'active', sent_at: new Date().toISOString(), recipients_count: people.length,
    }).eq('id', params.id).eq('status', 'scheduled').select('id')
    if (claimErr) return NextResponse.json({ error: claimErr.message }, { status: 500 })
    if (!claimed?.length) return NextResponse.json({ error: 'This campaign has already been sent' }, { status: 409 })

    // Everyone is written down before the first text, so a long send can carry on and nobody is texted twice.
    const ok = new Set(people.map(p => p.id)), dropped = (pickedIds ?? []).filter(id => !ok.has(id))
    let queueErr: string | null = null
    for (const some of chunks(dropped, 100)) queueErr ??= (await supabaseAdmin.from('campaign_recipients').update({ status: 'failed', error_message: 'not_eligible' }).eq('campaign_id', params.id).in('customer_id', some)).error?.message ?? null
    for (const some of chunks(people)) queueErr ??= (await supabaseAdmin.from('campaign_recipients').upsert(some.map(p => ({
      campaign_id: params.id, customer_id: p.id, business_id: bid, channel: (c.channel as string) ?? 'sms', status: 'pending',
    })), { onConflict: 'campaign_id,customer_id', ignoreDuplicates: true })).error?.message ?? null
    if (queueErr) {
      noted(await supabaseAdmin.from('campaigns').update({ status: 'scheduled', sent_at: null, recipients_count: null }).eq('id', params.id), 'campaigns update')
      return NextResponse.json({ error: 'The list could not be saved, so nothing was sent: ' + queueErr, sent: 0 }, { status: 500 })
    }
  }

  // error_message 'sending' = being texted now. A row left like that by a crash is not texted again: it may have gone out.
  const { data: waiting, error: waitErr } = await allRows(supabaseAdmin.from('campaign_recipients').select('id, customer_id').eq('campaign_id', params.id).eq('status', 'pending').is('error_message', null).order('id'))
  if (waitErr) return NextResponse.json({ error: waitErr.message }, { status: 500 })
  const rows = (waiting ?? []) as Array<{ id: string; customer_id: string }>
  if (body.preview) return NextResponse.json({ preview: true, carry_on: true, count: rows.length })
  const now = new Map((rows.length ? (await smsAudience(bid, { ids: rows.map(r => r.customer_id) })).people : []).map(p => [p.id, p]))
  const mark = async (id: string, v: { status: string; error_message: string | null; sent_at?: string }) => noted(await supabaseAdmin.from('campaign_recipients').update(v).eq('id', id), 'campaign_recipients update')

  const run = await textMany(rows, async row => {
    const { data: mine, error: claimErr } = await supabaseAdmin.from('campaign_recipients').update({ error_message: 'sending' }).eq('id', row.id).eq('status', 'pending').is('error_message', null).select('id')
    if (claimErr) { console.error('[campaigns/send] could not mark a person, so stopped before texting them:', claimErr.message); return 'stop' }
    if (!mine?.length) return 'skip'
    const p = now.get(row.customer_id)
    if (!p) { await mark(row.id, { status: 'failed', error_message: 'not_eligible' }); return 'failed' }
    const r = await sendSMS(p.phone, say(p), { category: 'marketing', businessId: bid, customerId: p.id })
    if (stopsAll(r.error)) { await mark(row.id, { status: 'pending', error_message: null }); return 'stop' }
    await mark(row.id, r.ok ? { status: 'sent', error_message: null, sent_at: new Date().toISOString() } : { status: 'failed', error_message: (r.error ?? 'sms_error').slice(0, 200) })
    return r.ok ? 'sent' : 'failed'
  }, until)

  const count = async (status: string) => {
    const { count: n, error } = await supabaseAdmin.from('campaign_recipients').select('id', { count: 'exact', head: true }).eq('campaign_id', params.id).eq('status', status)
    if (error) console.error('[campaigns/send] sent, but not counted:', error.message)
    return n ?? 0
  }
  const [sentAll, failedAll] = await Promise.all([count('sent'), count('failed')])
  const { error: doneErr } = await supabaseAdmin.from('campaigns').update({
    sent_count: sentAll, failed_count: failedAll,
    ...(run.left ? {} : { status: 'completed', sent_at_final: new Date().toISOString(), completed_at: new Date().toISOString() }),
  }).eq('id', params.id)
  if (doneErr) console.error('[campaigns/send] sent, but the result was not saved:', doneErr.message)

  return NextResponse.json({ ok: true, sent: run.sent, failed: run.failed, left: run.left, more: run.left > 0 && !run.stopped, stopped: run.stopped, total: sentAll + failedAll + run.left })
}

export const POST = withErrorCapture('marketing/campaigns/send', _POST)
