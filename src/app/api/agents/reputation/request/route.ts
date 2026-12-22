export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 30

import { NextResponse } from 'next/server'
import { createServerSupabaseClient } from '@/lib/supabase-server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { sendSMS } from '@/lib/clicksend'
import { sendEmail } from '@/lib/external-apis'

async function _POST(req: Request) {
  const supabase = createServerSupabaseClient()
  const { data: { user }, error: authError } = await supabase.auth.getUser()
  if (authError || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const { data: biz } = await supabaseAdmin
    .from('businesses').select('id,name,google_place_id').eq('user_id', user.id).eq('is_active', true).limit(1).maybeSingle()
  if (!biz) return NextResponse.json({ error: 'Business not found' }, { status: 404 })

  const body = await req.json().catch(() => null) as { customer_id?: string } | null
  if (!body?.customer_id) return NextResponse.json({ error: 'customer_id required' }, { status: 400 })

  const { data: customer } = await supabaseAdmin
    .from('pos_customers').select('name,phone,email,marketing_consent').eq('id', body.customer_id).eq('business_id', biz.id).maybeSingle()
  if (!customer) return NextResponse.json({ error: 'Customer not found' }, { status: 404 })
  // EMAIL-CONSOLIDATE: per-channel consent (sms_consent / email_consent) is enforced at the send
  // chokepoints below — no ad-hoc combined marketing_consent pre-gate here.

  const placeId = String(biz.google_place_id ?? '')
  // LIVE-REPAIR-3 C8 — g.page/<place_id>/review is not a valid link (g.page takes a short name,
  // not a Place ID). Google's write-review URL for a Place ID is the one below — the same one
  // reviews/auto-request already sends.
  const reviewLink = placeId ? 'https://search.google.com/local/writereview?placeid=' + encodeURIComponent(placeId) : ''
  const firstName = String(customer.name ?? 'there').split(' ')[0]
  const msg = 'Hi ' + firstName + '! Hope you enjoyed your visit to ' + String(biz.name) + '. Mind leaving us a quick Google review? It means a lot: ' + reviewLink

  let channel: 'sms' | 'email' | null = null

  if (customer.phone) {
    // AUD-1: send via the app's ClickSend SMS helper (Twilio npm pkg was dropped); sendSMS
    // checks its own credentials and returns ok=false when SMS isn't configured → email fallback.
    try {
      const sms = await sendSMS(String(customer.phone), msg, { category: 'marketing', businessId: biz.id, customerId: body.customer_id })
      if (sms.ok) channel = 'sms'
    } catch { /* try email */ }
  }

  if (!channel && customer.email) {
    const emailed = await sendEmail(
      { to: String(customer.email), subject: 'How was your visit to ' + String(biz.name) + '?', html: '<p>' + msg + '</p>' },
      { category: 'marketing', businessId: biz.id, customerId: body.customer_id },
    )
    if (emailed) channel = 'email'
  }

  if (!channel) return NextResponse.json({ error: 'No contact method available' }, { status: 422 })

  const { error: logErr } = await supabaseAdmin.from('review_requests').insert({
    business_id: biz.id,
    customer_id: body.customer_id,
    channel,
    message_preview: msg.slice(0, 500),
    status: 'sent',
    sent_at: new Date().toISOString(),
  })

  if (logErr) console.error('[reputation/request] sent, but not recorded:', logErr.message)

  return NextResponse.json({ ok: true, channel })
}

export const POST = withErrorCapture('agents/reputation/request', _POST)
