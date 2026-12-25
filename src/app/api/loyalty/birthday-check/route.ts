export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { allRows } from '@/lib/pos/read-all'
import { noted } from '@/lib/db/saved'
import { NextResponse } from 'next/server'
import { sendSMS } from '@/lib/clicksend'
import { bornOn } from '@/lib/loyalty/birthday-today'
import { aestDateParts } from '@/lib/loyalty/lifecycle'
import { createServerSupabaseClient } from '@/lib/supabase-server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { withErrorCapture } from '@/lib/api/with-error-capture'

async function _POST(req: Request) {
  const supabase = createServerSupabaseClient()
  const { data: { user }, error: authErr } = await supabase.auth.getUser()
  if (authErr || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const body = await req.json().catch(() => ({}))
  const business_id = String(body.business_id ?? '')
  if (!business_id) return NextResponse.json({ error: 'business_id required' }, { status: 400 })

  const { data: biz } = await supabase.from('businesses').select('id').eq('id', business_id).eq('user_id', user.id).single()
  if (!biz) return NextResponse.json({ error: 'Not found' }, { status: 404 })

  const { data: config } = await supabaseAdmin.from('pos_loyalty_config').select('birthday_reward_text, points_per_dollar').eq('business_id', business_id).maybeSingle()
  if (!config?.birthday_reward_text) return NextResponse.json({ ok: true, sent: 0, message: 'No birthday reward configured' })

  // FIX-NINE-1 — birthday is a date column: a LIKE filter is refused by the database, so nobody was ever found.
  const { data: members, error: readErr } = await allRows(supabaseAdmin
    .from('pos_customers')
    .select('id, name, phone, birthday, points_balance, loyalty_points')
    .eq('business_id', business_id)
    .eq('marketing_consent', true)
    .not('birthday', 'is', null)
    .not('phone', 'is', null).order('id'))
  if (readErr) return NextResponse.json({ error: readErr.message }, { status: 500 })
  const customers = bornOn(members ?? [], aestDateParts().mmdd)

  let sent = 0
  const results: Array<{ name: string; ok: boolean; error?: string }> = []

  for (const c of customers ?? []) {
    const msg = `Happy Birthday, ${c.name?.split(' ')[0] ?? 'there'}! 🎂 ${config.birthday_reward_text} Show this message in store to redeem. Reply STOP to unsubscribe.`
    const result = await sendSMS(c.phone!, msg, { category: 'marketing', businessId: business_id, customerId: c.id })
    if (result.ok) {
      noted(await supabaseAdmin.from('pos_loyalty_transactions').insert({
        business_id, customer_id: c.id, type: 'birthday',
        points_delta: 0, stamps_delta: 0,
        reward_redeemed: config.birthday_reward_text,
        created_at: new Date().toISOString(),
      }), 'pos_loyalty_transactions insert')
      sent++
    }
    results.push({ name: c.name ?? '', ok: result.ok, error: result.error })
  }

  return NextResponse.json({ ok: true, sent, total: (customers ?? []).length, results })
}

export const POST = withErrorCapture('loyalty/birthday-check', _POST)
