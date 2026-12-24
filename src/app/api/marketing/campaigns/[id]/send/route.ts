export const dynamic = 'force-dynamic'
export const maxDuration = 60

import { noted } from '@/lib/db/saved'
import { NextResponse } from 'next/server'
import { sendSMS } from '@/lib/clicksend'
import { createServerSupabaseClient } from '@/lib/supabase-server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { withErrorCapture } from '@/lib/api/with-error-capture'

function interpolate(template: string, vars: Record<string, string>): string {
  return template.replace(/\{(\w+)\}/g, (_, key) => vars[key] ?? '')
}

async function _POST(_req: Request, { params }: { params: { id: string } }) {
  const supabase = createServerSupabaseClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const { data: campaign } = await supabaseAdmin.from('campaigns').select('*').eq('id', params.id).maybeSingle()
  if (!campaign) return NextResponse.json({ error: 'Not found' }, { status: 404 })

  const { data: biz } = await supabaseAdmin.from('businesses').select('*').eq('id', (campaign as Record<string,unknown>).business_id as string).maybeSingle()
  if (!biz || (biz as Record<string,unknown>).user_id !== user.id) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })

  const c = campaign as Record<string, unknown>
  const b = biz as Record<string, unknown>

  // One send per campaign: a second tap (or a retry after a slow first one) must not text everyone again.
  if (c.sent_at || c.status !== 'scheduled') return NextResponse.json({ error: 'This campaign has already been sent' }, { status: 409 })

  // A hand-picked campaign goes to the people picked and nobody else.
  let pickedIds: string[] | null = null
  if (c.target_type === 'manual') {
    const { data: picked, error: pickErr } = await supabaseAdmin.from('campaign_recipients').select('customer_id').eq('campaign_id', params.id)
    if (pickErr) return NextResponse.json({ error: pickErr.message }, { status: 500 })
    pickedIds = (picked ?? []).map(p => p.customer_id as string)
    if (!pickedIds.length) return NextResponse.json({ error: 'No customers were chosen for this campaign', sent: 0 }, { status: 400 })
  }

  let customerQuery = supabaseAdmin
    .from('pos_customers')
    .select('id,name,email,phone,segment,days_since_visit,birthday,total_spent,visit_count,marketing_consent,tags')
    .eq('business_id', c.business_id as string)
    .eq('marketing_consent', true)

  if (c.target_type === 'segment' && c.target_segment) {
    customerQuery = (customerQuery as typeof customerQuery).eq('segment', c.target_segment as string)
  } else if (c.target_type === 'tag' && c.target_tag) {
    customerQuery = (customerQuery as typeof customerQuery).contains('tags', [c.target_tag as string])
  } else if (pickedIds) {
    customerQuery = (customerQuery as typeof customerQuery).in('id', pickedIds)
  }

  const { data: customers, error: custErr } = await customerQuery.limit(500)
  if (custErr) return NextResponse.json({ error: custErr.message }, { status: 500 })
  if (!customers?.length) return NextResponse.json({ error: 'No eligible customers found', sent: 0 }, { status: 400 })
  const smsEnabled = !!(process.env.CLICKSEND_USERNAME && process.env.CLICKSEND_API_KEY)

  let sent = 0, failed = 0, noPhone = 0

  // Refuse before claiming: with no SMS account every text fails and the campaign would be spent.
  if (!smsEnabled && (c.channel === 'sms' || c.channel === 'both')) {
    return NextResponse.json({ error: 'SMS is not connected yet, so nothing was sent', not_configured: true, sent: 0 }, { status: 400 })
  }

  // BROKEN-WRITES-1 (B12) — 'sending' is not an allowed status; 'active' is. The filter makes this the claim:
  // if the row is no longer waiting to be sent, or cannot be marked, nobody is texted.
  const { data: claimed, error: claimErr } = await supabaseAdmin.from('campaigns').update({
    status: 'active',
    sent_at: new Date().toISOString(),
    recipients_count: customers.length,
  }).eq('id', params.id).eq('status', 'scheduled').select('id')
  if (claimErr) return NextResponse.json({ error: claimErr.message }, { status: 500 })
  if (!claimed?.length) return NextResponse.json({ error: 'This campaign has already been sent' }, { status: 409 })

  for (const customer of customers) {
    const cu = customer as Record<string, unknown>
    const firstName = ((cu.name as string) ?? '').split(' ')[0]
    const vars: Record<string, string> = {
      first_name: firstName,
      business_name: (b.name as string) ?? '',
      days_since_visit: String(cu.days_since_visit ?? ''),
      total_spend: `$${Number(cu.total_spent ?? 0).toFixed(2)}`,
      visit_count: String(cu.visit_count ?? 0),
      google_url: (b.google_business_url as string) ?? '',
      offer: '$10 off',
    }

    const messageText = interpolate((c.message as string) ?? '', vars)

    const { data: recipientRow } = noted(await supabaseAdmin.from('campaign_recipients').upsert({
      campaign_id: params.id,
      customer_id: cu.id as string,
      business_id: c.business_id as string,
      channel: (c.channel as string) ?? 'sms',
      status: 'pending',
    }, { onConflict: 'campaign_id,customer_id' }).select('id').maybeSingle(), 'campaign_recipients upsert')

    if (c.channel === 'sms' || c.channel === 'both') {
      if (!cu.phone) {
        noPhone++
        if (recipientRow) noted(await supabaseAdmin.from('campaign_recipients').update({ status: 'failed', error_message: 'no_phone' }).eq('id', (recipientRow as Record<string,unknown>).id as string), 'campaign_recipients update')
        continue
      }
      if (!smsEnabled) {
        if (recipientRow) noted(await supabaseAdmin.from('campaign_recipients').update({ status: 'failed', error_message: 'twilio_not_configured' }).eq('id', (recipientRow as Record<string,unknown>).id as string), 'campaign_recipients update')
        failed++
        continue
      }
      try {
        const smsResult = await sendSMS(cu.phone as string, messageText, { category: 'marketing', businessId: c.business_id as string, customerId: cu.id as string })
        const rId = (recipientRow as Record<string,unknown>)?.id as string
        if (smsResult.ok) {
          if (rId) noted(await supabaseAdmin.from('campaign_recipients').update({ status: 'sent', sent_at: new Date().toISOString() }).eq('id', rId), 'campaign_recipients update')
          sent++
        } else {
          if (rId) noted(await supabaseAdmin.from('campaign_recipients').update({ status: 'failed', error_message: smsResult.error ?? 'sms_error' }).eq('id', rId), 'campaign_recipients update')
          failed++
        }
      } catch (e) {
        const rId = (recipientRow as Record<string,unknown>)?.id as string
        if (rId) noted(await supabaseAdmin.from('campaign_recipients').update({ status: 'failed', error_message: (e as Error).message.slice(0, 200) }).eq('id', rId), 'campaign_recipients update')
        failed++
      }
      await new Promise(r => setTimeout(r, 100))
    }
  }

  const { error: doneErr } = await supabaseAdmin.from('campaigns').update({
    status: 'completed',
    sent_at_final: new Date().toISOString(),
    completed_at: new Date().toISOString(),
    sent_count: sent,
    failed_count: failed,
  }).eq('id', params.id)
  if (doneErr) console.error('[campaigns/send] sent, but the result was not saved:', doneErr.message)

  return NextResponse.json({ ok: true, sent, failed, no_phone: noPhone, total: customers.length })
}

export const POST = withErrorCapture('marketing/campaigns/send', _POST)
