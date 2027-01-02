/** M28 — the reads behind the strip. Server only; the caller has checked who is asking. Each part fails on its own and says so. */
import { supabaseAdmin } from '@/lib/supabase-admin'
import { resolveBusinessTimezone } from '@/lib/aria/business-timezone'
import { dayRunsOver, salesToday } from '@/lib/money/trading-day'
import { billsDueBy } from '@/lib/money/load'
import { shopForecast } from '@/lib/forecast/item-forecast-load'
import { addDaysYmd, businessToday } from '@/lib/date-au'
import { weekdayName, type Strip } from './strip'

export async function loadStrip(businessId: string, may: { takings: boolean; needs: boolean }, now = new Date()): Promise<Strip> {
  const tz = await resolveBusinessTimezone(businessId), today = businessToday(tz), unread: Strip['unread'] = []
  const part = <T,>(key: Strip['unread'][number], p: Promise<T>, none: T) => p.catch((e: Error) => { console.error('[strip]', key, e.message); unread.push(key); return none })
  const [sales, delivery, needs] = await Promise.all([
    may.takings ? part('sales', readSales(businessId, tz, now), null) : null,
    part('delivery', nextDelivery(businessId, today), null),
    may.needs ? part('needs', readNeeds(businessId, today, may.takings), []) : null,
  ])
  return { sales, delivery, needs, unread }
}
async function readSales(businessId: string, tz: string, now: Date): Promise<Strip['sales']> {
  const [s, over] = await Promise.all([salesToday(businessId, now), dayRunsOver(businessId)])
  // The takings are still true when the forecast cannot be worked out.
  const f = await shopForecast(businessId, s.day, tz, over).catch((e: Error) => { console.error('[strip] forecast', e.message); return { ok: false as const } })
  return { taken: s.revenue, count: s.transaction_count, weekday: weekdayName(s.day), forecast: f.ok ? { amount: f.amount, out_by: f.out_by, guess: f.guess } : null }
}
/** Orders sent and not received. A draft was never ordered, so it is not "due". Late ones are looked for a fortnight back. */
async function nextDelivery(businessId: string, today: string): Promise<Strip['delivery']> {
  const { data, error } = await supabaseAdmin.from('pos_purchase_orders').select('id, supplier_id, expected_date, status').eq('business_id', businessId)
    .gte('expected_date', addDaysYmd(today, -14)).lte('expected_date', addDaysYmd(today, 60)).order('expected_date', { ascending: true }).limit(100)
  if (error) throw new Error(error.message)
  const open = (data ?? []).filter(p => !['draft', 'received', 'cancelled', 'void'].includes(String(p.status ?? '').toLowerCase())), p = open[0]
  if (!p) return null
  let supplier = 'A delivery'
  if (p.supplier_id) {
    const s = await supabaseAdmin.from('pos_suppliers').select('name').eq('business_id', businessId).eq('id', p.supplier_id).maybeSingle()
    if (s.error) throw new Error(s.error.message)
    if (s.data?.name) supplier = String(s.data.name)
  }
  const date = String(p.expected_date).slice(0, 10)
  return { supplier, date, in_days: Math.round((Date.parse(date) - Date.parse(today)) / 86_400_000), more: open.filter(o => String(o.expected_date).slice(0, 10) === date).length - 1 }
}
async function readNeeds(businessId: string, today: string, money: boolean): Promise<NonNullable<Strip['needs']>> {
  const [waiting, bills] = await Promise.all([
    supabaseAdmin.from('aria_autopilot_actions').select('id', { count: 'exact', head: true }).eq('business_id', businessId).eq('status', 'pending'),
    money ? billsDueBy(businessId, today, addDaysYmd(today, -1)) : [],
  ])
  if (waiting.error) throw new Error(waiting.error.message)
  const n = waiting.count ?? 0, out: NonNullable<Strip['needs']> = []
  if (n) out.push({ says: `${n} ${n === 1 ? 'decision waits' : 'decisions wait'} for you`, href: '/dashboard/approvals' })
  if (bills.length) out.push({ says: `${bills.length} supplier ${bills.length === 1 ? 'bill is' : 'bills are'} overdue`, href: '/dashboard/cash-flow' })
  return out
}
