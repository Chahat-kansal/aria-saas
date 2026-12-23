import { supabaseAdmin } from '@/lib/supabase-admin'
import { menuNotice, NO_DAYS, readDayRules, type DayRules, type RuleRow, type Venue } from '@/lib/pos/day-surcharge'

/** POS-2 — the owner's weekend and holiday surcharges, with where the shop is. Callers have checked the business. */
export async function readDaySurcharge(businessId: string, outletId?: string | null): Promise<{ rules: DayRules; venue: Venue; error: string | null }> {
  const [r, b, o] = await Promise.all([
    supabaseAdmin.from('pos_surcharge_rules').select('id, payment_type, amount, is_active, day_of_week').eq('business_id', businessId).in('payment_type', ['day', 'public_holiday']),
    supabaseAdmin.from('businesses').select('timezone, business_state').eq('id', businessId).maybeSingle(),
    outletId ? supabaseAdmin.from('pos_outlets').select('timezone, state').eq('id', outletId).eq('business_id', businessId).maybeSingle() : Promise.resolve({ data: null, error: null }),
  ])
  const failed = r.error ?? b.error ?? o.error
  if (failed) { console.error('[day-surcharge] not read:', failed.message); return { rules: NO_DAYS, venue: {}, error: failed.message } }
  const biz = b.data as { timezone?: string | null; business_state?: string | null } | null, out = o.data as { timezone?: string | null; state?: string | null } | null
  return { rules: readDayRules(r.data as RuleRow[]), venue: { timezone: out?.timezone || biz?.timezone, state: out?.state || biz?.business_state }, error: null }
}
/** For a public menu. Null when there is none, or when it could not be read (then nobody knows what to print). */
export const readMenuNotice = async (businessId: string): Promise<string | null> => menuNotice((await readDaySurcharge(businessId)).rules)
