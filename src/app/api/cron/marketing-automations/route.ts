export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 300

import { GROSS_STATUSES } from '@/lib/pos/revenue'
import { allRows } from '@/lib/pos/read-all'
import { stoppedShops } from '@/lib/aria/stop-all'
import { NextResponse } from 'next/server'
import { verifyCronAuth } from '@/lib/auth/cron'
import { withCronRetry } from '@/lib/api/retry'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { trackCron } from '@/app/api/cron/_lib/track-cron'
import { bornOn } from '@/lib/loyalty/birthday-today'
import { aestDateParts } from '@/lib/loyalty/lifecycle'

async function _GET(req: Request) {
  const denied = verifyCronAuth(req)
  if (denied) return denied

  const cronId = crypto.randomUUID()
  await supabaseAdmin.from('cron_logs').insert({
    id: cronId, job_name: 'marketing-automations', status: 'running', started_at: new Date().toISOString(),
  })

  let birthdaySent = 0, reviewRequestsQueued = 0

  try {
    const today = new Date()

    // Birthday automation — customers with birthday today who have marketing consent
    // FIX-NINE-1 — birthday is a date column, so the old LIKE filter was refused by the database every night. Matched in code.
    const { data: withBirthday, error: bdayErr } = await allRows(supabaseAdmin
      .from('pos_customers')
      .select('id,name,phone,email,business_id,birthday')
      .eq('marketing_consent', true)
      .not('phone', 'is', null)
      .not('birthday', 'is', null).order('id'))
    if (bdayErr) console.error('[marketing-automations] birthdays not read:', bdayErr.message)
    // A business with loyalty birthday rewards on already sends its own message (cron/loyalty-birthday): no second one.
    const { data: rewarded, error: cfgErr } = await supabaseAdmin.from('pos_loyalty_config').select('business_id').eq('birthday_enabled', true).neq('program_type', 'off')
    if (cfgErr) console.error('[marketing-automations] loyalty settings not read, no birthday drafts today:', cfgErr.message)
    const hasOwn = new Set((rewarded ?? []).map(r => r.business_id as string))
    const born = cfgErr ? [] : bornOn((withBirthday ?? []) as Array<Record<string, unknown>>, aestDateParts(today).mmdd).filter(c => !hasOwn.has(c.business_id as string))

    const halted = await stoppedShops(born.map(c => c.business_id as string)) // M11P3
    const birthdayCustomers = born.filter(c => !halted.has(c.business_id as string))

    const yearStart = `${today.getFullYear()}-01-01`

    for (const customer of birthdayCustomers) {
      const c = customer as Record<string, unknown>

      // Idempotency: skip if a birthday campaign was already sent for this customer this year
      // Check campaign_recipients joined with campaigns.type='birthday'
      const { data: existingRecipient } = await supabaseAdmin
        .from('campaign_recipients')
        .select('id, campaigns!inner(type)')
        .eq('customer_id', c.id as string)
        .eq('business_id', c.business_id as string)
        .gte('created_at', yearStart)
        .limit(1)
        .maybeSingle()

      if (existingRecipient) continue

      const { data: biz } = await supabaseAdmin.from('businesses').select('name').eq('id', c.business_id as string).maybeSingle()
      const firstName = ((c.name as string) ?? '').split(' ')[0]
      const message = `Happy birthday ${firstName}! 🎂 Celebrate with us at ${(biz as Record<string,unknown>)?.name ?? 'our store'} — enjoy $10 off your next visit this week. You deserve it!`

      // Create the campaign
      const { data: camp, error: campErr } = await supabaseAdmin.from('campaigns').insert({
        business_id: c.business_id as string,
        name: `Birthday — ${c.name as string}`,
        type: 'promotion', // the table has no 'birthday' type; the name says what it is
        channel: 'sms',
        target_type: 'manual',
        message,
        status: 'scheduled', // BROKEN-WRITES-1: 'pending' was refused. No time set = waiting for the owner to send it
        aria_generated: true,
      }).select('id').maybeSingle()
      if (campErr) console.error('[marketing-automations] campaign not saved:', campErr.message)

      if (camp) {
        // Queue recipient
        const { error: recErr } = await supabaseAdmin.from('campaign_recipients').insert({
          campaign_id: (camp as Record<string,unknown>).id as string,
          customer_id: c.id as string,
          business_id: c.business_id as string,
          channel: 'sms',
          status: 'pending',
        })
        if (recErr) console.error('[marketing-automations] recipient not saved:', recErr.message)
        else birthdaySent++
      }
    }

    // Review request automation — customers who visited in last 2 hours
    const twoHoursAgo = new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString()
    const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString()

    const { data: recentSales } = await allRows(supabaseAdmin
      .from('pos_sales')
      .select('customer_id,business_id,total_amount')
      .gte('created_at', twoHoursAgo)
      // M76 — a finished sale only: a table still eating (open bill) is not asked for a review.
      .in('status', [...GROSS_STATUSES])
      .not('customer_id', 'is', null)
      .gte('total_amount', 20).order('id'))

    const processed = new Set<string>()
    for (const sale of recentSales ?? []) {
      const s = sale as Record<string, unknown>
      const key = `${s.customer_id}-${s.business_id}`
      if (processed.has(key)) continue
      processed.add(key)

      const { data: customer } = await supabaseAdmin.from('pos_customers')
        .select('id,name,phone,marketing_consent,segment').eq('id', s.customer_id as string).maybeSingle()
      const cu = customer as Record<string, unknown> | null
      if (!cu?.marketing_consent || !cu?.phone) continue
      if (!['champions','loyal','regular'].includes((cu.segment as string) ?? '')) continue

      const { data: biz } = await supabaseAdmin.from('businesses').select('name,google_business_url').eq('id', s.business_id as string).maybeSingle()
      const b = biz as Record<string, unknown> | null
      if (!b?.google_business_url) continue

      // Check not recently requested — use campaign_recipients as a proxy
      const { data: recentReq } = await supabaseAdmin
        .from('campaign_recipients')
        .select('id, campaigns!inner(type)')
        .eq('customer_id', cu.id as string)
        .eq('business_id', s.business_id as string)
        .gte('created_at', thirtyDaysAgo)
        .limit(1)
        .maybeSingle()
      if (recentReq) continue

      const firstName = ((cu.name as string) ?? '').split(' ')[0]
      const message = `Hi ${firstName}, thanks for visiting ${b.name as string}! We'd love your review — takes 30 seconds: ${b.google_business_url as string}`

      const { data: camp, error: campErr } = await supabaseAdmin.from('campaigns').insert({
        business_id: s.business_id as string,
        name: `Review request — ${cu.name as string}`,
        type: 'review_request',
        channel: 'sms',
        target_type: 'manual',
        message,
        status: 'scheduled', // BROKEN-WRITES-1: 'pending' was refused. No time set = waiting for the owner to send it
        aria_generated: true,
      }).select('id').maybeSingle()
      if (campErr) console.error('[marketing-automations] campaign not saved:', campErr.message)

      if (camp) {
        const { error: recErr } = await supabaseAdmin.from('campaign_recipients').insert({
          campaign_id: (camp as Record<string,unknown>).id as string,
          customer_id: cu.id as string,
          business_id: s.business_id as string,
          channel: 'sms',
          status: 'pending',
        })
        if (recErr) console.error('[marketing-automations] recipient not saved:', recErr.message)
        else reviewRequestsQueued++
      }
    }

    await supabaseAdmin.from('cron_logs').update({
      status: 'completed',
      finished_at: new Date().toISOString(),
      businesses_processed: 0,
      errors: { birthday_sent: birthdaySent, review_requests_queued: reviewRequestsQueued },
    }).eq('id', cronId)

    return NextResponse.json({ ok: true, birthday_sent: birthdaySent, review_requests_queued: reviewRequestsQueued })
  } catch (e) {
    const msg = (e as Error).message
    await supabaseAdmin.from('cron_logs').update({ status: 'failed', finished_at: new Date().toISOString(), errors: { message: msg } }).eq('id', cronId)
    return NextResponse.json({ error: msg }, { status: 500 })
  }
}

async function _GETTracked(req: Request) {
  return trackCron('marketing-automations', async () => _GET(req))
}
export const GET = withCronRetry('marketing-automations', _GETTracked)
