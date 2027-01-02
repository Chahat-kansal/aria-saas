import { supabaseAdmin } from '@/lib/supabase-admin'
import { addDaysYmd, businessNow, toAESTHourStart } from '@/lib/date-au'
import { loadApp } from '@/lib/cx/app-settings'

/**
 * M194 — "busier than usual right now", on the shop's community page. Off until the owner switches it on (Customer app).
 *
 * The last hour's completed sales against the same hour on the same weekday over the last eight weeks. Customers are only ever given one of
 * three words: no count, no money, no percentage, in the answer or the log. Too little history, or a small shop where one sale more or less
 * would change the word, gives nothing. So does an hour with no sales: that may be a closed door or a till that is not syncing.
 */
export type Pulse = 'busier' | 'usual' | 'quieter'
const WEEKS = 8, NEED = 4, SMALLEST = 5

/** Pure. `before` is the same hour in earlier weeks; an hour with nothing in it was not trading and does not count. */
export function pulseOf(now: number, before: readonly number[]): Pulse | null {
  const traded = before.filter(n => n > 0).sort((a, b) => a - b)
  if (now <= 0 || traded.length < NEED) return null
  const mid = Math.floor(traded.length / 2), usual = traded.length % 2 ? traded[mid] : (traded[mid - 1] + traded[mid]) / 2
  if (usual < SMALLEST) return null
  return now >= usual * 1.4 && now - usual >= 3 ? 'busier' : now <= usual * 0.6 && usual - now >= 3 ? 'quieter' : 'usual'
}

/** The hour that ends at this wall-clock minute, `weeks` weeks back, in the shop's own time (so the clocks changing does not move it). */
export function hourEnding(now: Date, weeks: number, tz: string | null): [string, string] {
  const wall = businessNow(tz, now), m = new Intl.DateTimeFormat('en-AU', { timeZone: wall.timezone, hour: 'numeric', minute: 'numeric', hourCycle: 'h23' }).formatToParts(now)
  const part = (t: string) => Number(m.find(p => p.type === t)?.value ?? 0)
  const end = Date.parse(toAESTHourStart(addDaysYmd(wall.date, -7 * weeks), part('hour'), tz)) + part('minute') * 60_000
  return [new Date(end - 3_600_000).toISOString(), new Date(end).toISOString()]
}

const kept = new Map<string, { until: number; pulse: Pulse | null }>()
/** At most one look per shop every five minutes from this server. Any failed read says nothing. */
export async function shopPulse(businessId: string, tz: string | null, now = new Date()): Promise<Pulse | null> {
  if (!(await loadApp(businessId)).pulse.on) { kept.delete(businessId); return null }
  const had = kept.get(businessId)
  if (had && had.until > now.getTime()) return had.pulse
  const counts = await Promise.all(Array.from({ length: WEEKS + 1 }, async (_, w) => {
    const [from, to] = hourEnding(now, w, tz)
    const { count, error } = await supabaseAdmin.from('pos_sales').select('id', { count: 'exact', head: true }).eq('business_id', businessId).eq('status', 'completed').not('is_training', 'is', true).gt('created_at', from).lte('created_at', to)
    if (error || typeof count !== 'number') { console.error('[shop-pulse] sales not counted:', error?.message ?? 'no count'); return null }
    return count
  }))
  if (counts.includes(null)) return null
  const [current, ...before] = counts as number[], pulse = pulseOf(current, before)
  if (kept.size > 500) kept.clear()
  kept.set(businessId, { until: now.getTime() + 300_000, pulse })
  return pulse
}
