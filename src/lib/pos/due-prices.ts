import type { SupabaseClient } from '@supabase/supabase-js'
import { inWindow, venueClock } from '@/lib/pos/venue-clock'

/**
 * POS-1 — prices the owner set for later, put on the item when they are due on the venue's own clock.
 *
 *   timed prices      (scheduled_price_changes)     on in their hours, off after
 *   one-off changes   (pos_scheduled_price_changes) from their date, back again at ends_at
 *   future prices     (pos_future_prices)           from their date
 *
 * Timed prices were looked at ONCE a day, at 09:00 UTC, so a 5pm to 6pm price never came on. Future prices
 * were applied only when somebody opened the Future Prices page. Now every 5 minutes, all three.
 * A price is changed only if it is still the one just read, so two runs cannot fight.
 */
type Row = Record<string, unknown>
const cents = (n: unknown) => Math.round((Number(n) || 0) * 100)

export interface DueResult { turnedOn: number; turnedOff: number; changed: number; ended: number; errors: string[] }

export async function applyDuePrices(db: SupabaseClient, at: Date = new Date(), businessId?: string): Promise<DueResult> {
  const out: DueResult = { turnedOn: 0, turnedOff: 0, changed: 0, ended: 0, errors: [] }
  const fail = (what: string, e: { message: string } | null | undefined) => { if (e) out.errors.push(what + ': ' + e.message); return !!e }
  const read = async (table: string, cols: string, narrow: (q: any) => any): Promise<Row[]> => { // eslint-disable-line @typescript-eslint/no-explicit-any
    let q = narrow(db.from(table).select(cols))
    if (businessId) q = q.eq('business_id', businessId)
    const { data, error } = await q
    return fail(table, error) ? [] : (data ?? []) as Row[]
  }
  // A date is due somewhere in the world up to a day before UTC says so; the venue's own date decides below.
  const soon = new Date(at.getTime() + 24 * 3600_000).toISOString().slice(0, 10)
  const [future, oneOff, ending, timed] = await Promise.all([
    read('pos_future_prices', 'id, business_id, product_id, new_price, effective_date', q => q.eq('applied', false).lte('effective_date', soon).order('effective_date', { ascending: true })),
    read('pos_scheduled_price_changes', 'id, business_id, product_id, new_price, original_price, effective_date', q => q.eq('status', 'scheduled').lte('effective_date', soon).order('effective_date', { ascending: true })),
    read('pos_scheduled_price_changes', 'id, business_id, product_id, new_price, original_price', q => q.eq('status', 'active').not('ends_at', 'is', null).lte('ends_at', at.toISOString())),
    read('scheduled_price_changes', 'id, business_id, product_id, original_price, timed_price, days_of_week, start_time, end_time', q => q.eq('is_active', true).not('product_id', 'is', null)),
  ])
  const bids = [...new Set([...future, ...oneOff, ...ending, ...timed].map(r => String(r.business_id)))]
  if (bids.length === 0) return out
  const { data: shops, error: shopsErr } = await db.from('businesses').select('id, timezone').in('id', bids)
  if (fail('businesses', shopsErr)) return out
  const clocks = new Map((shops ?? []).map((b: { id: string; timezone: string | null }) => [b.id, venueClock(b.timezone, at)]))

  const now = async (r: Row): Promise<number | null> => {
    const { data, error } = await db.from('pos_products').select('price').eq('id', r.product_id).eq('business_id', r.business_id).maybeSingle()
    return fail('price of ' + r.product_id, error) || !data ? null : Number(data.price)
  }
  const set = async (r: Row, from: number, to: number): Promise<boolean> => {
    if (cents(from) === cents(to)) return true
    const { data, error } = await db.from('pos_products').update({ price: to, updated_at: at.toISOString() }).eq('id', r.product_id).eq('business_id', r.business_id).eq('price', from).select('id')
    return !fail('changing ' + r.product_id, error) && !!data?.length
  }
  const mark = async (table: string, id: unknown, patch: Row) => !fail(table, (await db.from(table).update(patch).eq('id', id)).error)

  // A timed price that is on hides the everyday price. A change of the everyday price goes there instead.
  const hiding = (r: Row, price: number) => timed.find(t => t.product_id === r.product_id && t.business_id === r.business_id && cents(t.timed_price) === cents(price) && isOn(t))
  const isOn = (t: Row) => { const c = clocks.get(String(t.business_id)); return !!c && inWindow(c, t.days_of_week as number[] | null, t.start_time as string, t.end_time as string) }
  const setEveryday = async (r: Row, to: number): Promise<boolean> => {
    const price = await now(r); if (price === null) return false
    const over = hiding(r, price)
    if (!over) return set(r, price, to)
    over.original_price = to
    return mark('scheduled_price_changes', over.id, { original_price: to })
  }

  for (const r of ending) {
    if (r.original_price != null && !(await setEveryday(r, Number(r.original_price)))) continue
    if (await mark('pos_scheduled_price_changes', r.id, { status: 'completed' })) out.ended++
  }
  for (const r of [...future.map(f => ({ ...f, table: 'pos_future_prices' })), ...oneOff.map(f => ({ ...f, table: 'pos_scheduled_price_changes' }))] as Row[]) {
    const clock = clocks.get(String(r.business_id))
    if (!clock || String(r.effective_date).slice(0, 10) > clock.date) continue
    const was = await now(r); if (was === null) continue
    const over = hiding(r, was)
    if (!(await setEveryday(r, Number(r.new_price)))) continue
    const done = { applied: true, applied_at: at.toISOString() }
    if (await mark(String(r.table), r.id, r.table === 'pos_future_prices' ? done : { ...done, status: 'active', original_price: r.original_price ?? (over ? over.original_price : was) })) out.changed++
  }
  for (const t of timed) {
    const special = Number(t.timed_price), price = await now(t)
    if (!(special > 0) || price === null || !clocks.has(String(t.business_id))) continue
    if (isOn(t)) {
      if (cents(price) === cents(special)) continue
      // What to go back to is the price as it is now: the one saved with the schedule may be months old.
      if (cents(t.original_price) !== cents(price) && !(await mark('scheduled_price_changes', t.id, { original_price: price }))) continue
      if (await set(t, price, special)) out.turnedOn++
    } else if (Number(t.original_price) > 0 && cents(price) === cents(special) && !timed.some(o => o.id !== t.id && o.product_id === t.product_id && cents(o.timed_price) === cents(special) && isOn(o))) {
      if (await set(t, price, Number(t.original_price))) out.turnedOff++
    }
  }
  if (out.errors.length) console.error('[due-prices]', out.errors.join(' | '))
  return out
}
