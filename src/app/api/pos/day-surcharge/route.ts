export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { NextResponse } from 'next/server'
import { z } from 'zod'
import { withBusinessContext, type BusinessContext } from '@/lib/api/with-error-capture'
import { validateBody } from '@/lib/api/validate'
import { writeAuditLog } from '@/lib/pos/check-permission'
import { DAY_KINDS, holidayDates, kindOf, MAX_PERCENT, menuNotice, validPercent, type RuleRow } from '@/lib/pos/day-surcharge'
import { readDaySurcharge } from '@/lib/pos/day-surcharge-server'

/** POS-2 — weekend and public-holiday surcharge. A day set to null is off. Off is the default. */
const percent = z.union([z.number(), z.string()]).nullable()
const Body = z.object({ saturday: percent, sunday: percent, public_holiday: percent })
const NAMES = { saturday: 'Saturday surcharge', sunday: 'Sunday surcharge', public_holiday: 'Public holiday surcharge' }

async function answer(businessId: string) {
  const { rules, venue, error } = await readDaySurcharge(businessId)
  if (error) return NextResponse.json({ error: 'The surcharges could not be read. Try again.' }, { status: 500 })
  return NextResponse.json({ rules, venue, notice: menuNotice(rules), holidays: holidayDates(venue.state) })
}
const _GET = (_req: Request, _c: unknown, { businessId }: BusinessContext) => answer(businessId)

async function _PUT(req: Request, _c: unknown, { supabase, businessId, userId }: BusinessContext) {
  const parsed = await validateBody(req, Body)
  if ('error' in parsed) return parsed.error
  for (const k of DAY_KINDS) if (parsed.data[k] != null && parsed.data[k] !== '' && validPercent(parsed.data[k]) == null) return NextResponse.json({ error: `Enter a percentage up to ${MAX_PERCENT}, or turn the day off.` }, { status: 400 })
  const { data, error } = await supabase.from('pos_surcharge_rules').select('id, payment_type, amount, is_active, day_of_week').eq('business_id', businessId).in('payment_type', ['day', 'public_holiday']).order('created_at')
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  for (const k of DAY_KINDS) {
    const amount = validPercent(parsed.data[k]), mine = ((data ?? []) as RuleRow[]).filter(r => kindOf(r) === k)
    // Every saved row of the day says the same, so a doubled row can never bring an old percentage back.
    const w = mine.length > 0
      ? await supabase.from('pos_surcharge_rules').update({ is_active: amount != null, ...(amount != null ? { amount, surcharge_value: amount } : {}) }).in('id', mine.map(r => r.id as string)).eq('business_id', businessId)
      : amount != null
        ? await supabase.from('pos_surcharge_rules').insert({ business_id: businessId, name: NAMES[k], payment_method: 'all', payment_type: k === 'public_holiday' ? k : 'day', amount_type: 'percent', amount, surcharge_type: 'percentage', surcharge_value: amount, day_of_week: k === 'saturday' ? [6] : k === 'sunday' ? [0] : null, is_active: true })
        : null
    if (w?.error) return NextResponse.json({ error: w.error.message }, { status: 500 })
  }
  await writeAuditLog(supabase, { business_id: businessId, action: 'day_surcharge_changed', performed_by: userId, metadata: parsed.data })
  return answer(businessId)
}
export const GET = withBusinessContext('pos/day-surcharge', _GET)
export const PUT = withBusinessContext('pos/day-surcharge', _PUT)
