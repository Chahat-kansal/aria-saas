/** TRY-OUT — reads the shop's own sales, and puts the new name and price on and off the item. Server only. The caller has checked whose shop it is. */
import { supabaseAdmin } from '@/lib/supabase-admin'
import { loadDoc, mutateDoc } from '@/lib/inbox/store'
import { addDaysYmd, businessToday, toAESTStart, ymdDiffDays } from '@/lib/date-au'
import { readAll } from '@/lib/pos/read-all'
import { notifyOwner } from '@/lib/push/notifyOwner'
import { BEFORE_DAYS, DAYS, fallingShort, normaliseTryOuts, profitOf, resultOf, toBeat, type Item, type Look, type Result, type Seen, type TryOut } from './tryout'

type Line = { product_id: string; quantity: number | null; returned_quantity: number | null; line_total: number | null; pos_sales: { created_at: string } }
export type Sold = Map<string, Seen & { days: Set<string> }>

/** What each item sold from the start of `from` up to the start of `to`, on the shop's own days, with returns taken off. */
export async function soldBetween(businessId: string, tz: string | null, from: string, to: string, ids?: string[]): Promise<Sold> {
  const lines = await readAll<Line>((a, z) => {
    let q = supabaseAdmin.from('pos_sale_items').select('id, product_id, quantity, returned_quantity, line_total, pos_sales!inner(business_id, created_at, status)')
      .eq('pos_sales.business_id', businessId).eq('pos_sales.status', 'completed').gte('pos_sales.created_at', toAESTStart(from, tz)).lt('pos_sales.created_at', toAESTStart(to, tz)).not('product_id', 'is', null)
    if (ids) q = q.in('product_id', ids)
    return q.order('id').range(a, z)
  })
  const out: Sold = new Map()
  for (const l of lines) {
    const all = Number(l.quantity) || 0, left = Math.max(0, all - (Number(l.returned_quantity) || 0)), at = out.get(l.product_id) ?? { units: 0, revenue: 0, days: new Set<string>() }
    at.units += left; at.revenue += all ? ((Number(l.line_total) || 0) * left) / all : 0
    at.days.add(businessToday(tz, new Date(l.pos_sales.created_at))); out.set(l.product_id, at)
  }
  return out
}

interface Row { id: string; name: string; description: string | null; category_id: string | null; price: number | string | null; cost_price: number | string | null; gst_exempt: boolean | null; tax_rate: number | string | null; image_url: string | null }
const COLS = 'id, name, description, category_id, price, cost_price, gst_exempt, tax_rate, image_url'
const gstOn = (r: Row) => !r.gst_exempt && Number(r.tax_rate ?? 10) !== 0

export interface Shop { name: string; tz: string | null; today: string }
export async function loadShop(businessId: string): Promise<Shop> {
  const { data, error } = await supabaseAdmin.from('businesses').select('name, timezone').eq('id', businessId).maybeSingle()
  if (error || !data) throw new Error('[try-outs] shop: ' + (error?.message ?? 'not found'))
  const tz = (data.timezone as string | null) ?? null
  return { name: (data.name as string | null) ?? '', tz, today: businessToday(tz) }
}
/** Every item with its last four whole weeks. */
export async function loadItems(businessId: string, shop: Shop): Promise<Item[]> {
  const from = addDaysYmd(shop.today, -BEFORE_DAYS)
  const [rows, sold] = await Promise.all([
    readAll<Row>((a, z) => supabaseAdmin.from('pos_products').select(COLS).eq('business_id', businessId).eq('is_active', true).is('deleted_at', null).gt('price', 0).or('is_weight_based.is.null,is_weight_based.eq.false').order('id').range(a, z)),
    soldBetween(businessId, shop.tz, from, shop.today),
  ])
  const weeks = new Set(Array.from(sold.values()).flatMap(s => Array.from(s.days)).map(d => Math.floor(ymdDiffDays(from, d) / 7))).size
  return rows.map(r => ({
    id: r.id, name: r.name, description: r.description, category_id: r.category_id, price: Number(r.price), cost: r.cost_price == null ? null : Number(r.cost_price), gst: gstOn(r), image_url: r.image_url,
    units: sold.get(r.id)?.units ?? 0, revenue: sold.get(r.id)?.revenue ?? 0, weeks,
  }))
}
/** Items whose price something else is already going to move. Two hands on one price would leave neither result true. */
export async function plannedPrices(businessId: string): Promise<Set<string>> {
  const [timed, oneOff, future] = await Promise.all([
    supabaseAdmin.from('scheduled_price_changes').select('product_id').eq('business_id', businessId).eq('is_active', true).not('product_id', 'is', null).limit(1000),
    supabaseAdmin.from('pos_scheduled_price_changes').select('product_id').eq('business_id', businessId).in('status', ['scheduled', 'active']).limit(1000),
    supabaseAdmin.from('pos_future_prices').select('product_id').eq('business_id', businessId).eq('applied', false).limit(1000),
  ])
  const bad = timed.error ?? oneOff.error ?? future.error
  if (bad) throw new Error('[try-outs] price plans: ' + bad.message)
  return new Set([...(timed.data ?? []), ...(oneOff.data ?? []), ...(future.data ?? [])].map(r => String(r.product_id)))
}

export const loadTryOuts = async (businessId: string) => normaliseTryOuts((await loadDoc(businessId, 'try_outs')).config).list
/** Changes one try-out, only if it is still in the state the caller saw. False = somebody was first. */
async function change(businessId: string, id: string, from: TryOut['status'][], patch: Partial<TryOut>): Promise<boolean> {
  const { result } = await mutateDoc(businessId, 'try_outs', normaliseTryOuts, doc => {
    const hit = doc.list.some(t => t.id === id && from.includes(t.status))
    return { doc: hit ? { list: doc.list.map(t => (t.id === id ? { ...t, ...patch } : t)) } : doc, result: hit }
  })
  return !!result
}
export async function addTryOut(businessId: string, t: TryOut): Promise<boolean> {
  const { result } = await mutateDoc(businessId, 'try_outs', normaliseTryOuts, doc => {
    const free = !doc.list.some(x => x.status === 'waiting' || x.status === 'running')
    return { doc: free ? { list: [t, ...doc.list].slice(0, 40) } : doc, result: free }
  })
  return !!result
}

/** Puts `to` on the item only if it still carries `from`. False = the owner changed it by hand, and their change is left alone. */
async function wear(businessId: string, productId: string, from: Look, to: Look): Promise<boolean> {
  const { data, error } = await supabaseAdmin.from('pos_products').update({ name: to.name, description: to.line || null, price: to.price, updated_at: new Date().toISOString() })
    .eq('id', productId).eq('business_id', businessId).eq('price', from.price).eq('name', from.name).select('id')
  if (error) throw new Error('[try-outs] item: ' + error.message)
  return !!data?.length
}
const worn = async (businessId: string, productId: string, look: Look): Promise<boolean> => {
  const { data, error } = await supabaseAdmin.from('pos_products').select('name, price').eq('id', productId).eq('business_id', businessId).maybeSingle()
  if (error) throw new Error('[try-outs] item: ' + error.message)
  return !!data && data.name === look.name && Number(data.price) === look.price
}

/** How one is going, from the sales themselves. */
export interface Now { day: number; seen: Seen; line: number | null; result: Result | null; short: boolean }
export async function howItGoes(businessId: string, t: TryOut, shop: Shop, category: string[]): Promise<Now> {
  const day = Math.min(DAYS, Math.max(0, ymdDiffDays(t.start, shop.today) + 1)), over = shop.today > t.end || t.status === 'stopped', line = toBeat(t)
  const end = over ? addDaysYmd(t.end, 1) : addDaysYmd(shop.today, 1)
  const [mine, peers] = await Promise.all([soldBetween(businessId, shop.tz, t.start, end, [t.product_id]), over && category.length ? soldBetween(businessId, shop.tz, t.start, end, category) : new Map() as Sold])
  const got = mine.get(t.product_id), seen = { units: got?.units ?? 0, revenue: got?.revenue ?? 0 }
  return { day, seen, line, short: !over && line !== null && fallingShort(line, seen.units, day), result: over && t.status !== 'stopped' ? resultOf(t, seen, Array.from(peers.values()).reduce((s, p) => s + p.units, 0)) : null }
}
export async function besides(businessId: string, productId: string): Promise<string[]> {
  const { data: me, error } = await supabaseAdmin.from('pos_products').select('category_id').eq('id', productId).eq('business_id', businessId).maybeSingle()
  if (error) throw new Error('[try-outs] item: ' + error.message)
  if (!me?.category_id) return []
  const rows = await readAll<{ id: string }>((a, z) => supabaseAdmin.from('pos_products').select('id').eq('business_id', businessId).eq('category_id', me.category_id as string).neq('id', productId).order('id').range(a, z))
  return rows.map(r => r.id)
}

export async function keepIt(businessId: string, t: TryOut): Promise<'done' | 'by_hand' | 'gone'> {
  if (!(await change(businessId, t.id, ['ended', 'back'], { status: 'kept' }))) return 'gone'
  if (await wear(businessId, t.product_id, t.was, t.now) || await worn(businessId, t.product_id, t.now)) return 'done'
  await change(businessId, t.id, ['kept'], { status: 'back', by_hand: true })
  return 'by_hand'
}
export const leaveIt = (businessId: string, id: string) => change(businessId, id, ['ended'], { status: 'back' })
/** Stops one. The old name and price go back first, so a try-out is never called stopped while its price is still on. */
export async function stopIt(businessId: string, t: TryOut, today: string): Promise<void> {
  if (t.status === 'waiting') { await change(businessId, t.id, ['waiting'], { status: 'cancelled' }); if (await worn(businessId, t.product_id, t.now)) await wear(businessId, t.product_id, t.now, t.was); return }
  const back = await wear(businessId, t.product_id, t.now, t.was) || await worn(businessId, t.product_id, t.was)
  await change(businessId, t.id, ['running'], { status: 'stopped', end: today, ...(back ? {} : { by_hand: true }) })
}

/** Every five minutes: starts the ones whose day has come, ends the ones that are over, and says early when one is falling short. */
export async function runTryOuts(businessId?: string): Promise<{ started: number; ended: number; warned: number; errors: string[] }> {
  const out = { started: 0, ended: 0, warned: 0, errors: [] as string[] }
  let q = supabaseAdmin.from('agent_settings').select('business_id, config').eq('agent_type', 'try_outs')
  if (businessId) q = q.eq('business_id', businessId)
  const { data, error } = await q.limit(1000)
  if (error) return { ...out, errors: ['try-outs: ' + error.message] }
  for (const row of data ?? []) {
    const bid = row.business_id as string, live = normaliseTryOuts(row.config).list.filter(t => t.status === 'waiting' || t.status === 'running')
    if (!live.length) continue
    try {
      const shop = await loadShop(bid)
      for (const t of live) {
        if (t.status === 'waiting' && shop.today > t.end) { await change(bid, t.id, ['waiting'], { status: 'cancelled' }); continue }
        if (t.status === 'waiting' && shop.today >= t.start) {
          // The item first: if this stops half way, the next run finds the new look already on and only marks it.
          const on = await wear(bid, t.product_id, t.was, t.now) || await worn(bid, t.product_id, t.now)
          await change(bid, t.id, ['waiting'], on ? { status: 'running' } : { status: 'cancelled', by_hand: true }); if (on) out.started++
        } else if (t.status === 'running' && shop.today > t.end) {
          const back = await wear(bid, t.product_id, t.now, t.was) || await worn(bid, t.product_id, t.was)
          if (await change(bid, t.id, ['running'], { status: 'ended', ...(back ? {} : { by_hand: true }) })) {
            out.ended++
            void notifyOwner({ business_id: bid, subject_type: 'job', subject_id: t.id, reason: 'job_done', title: `${t.now.name}: two weeks are up`, body: 'See if it paid, then keep it or leave it.', url: '/dashboard/try-outs' })
          }
        } else if (t.status === 'running' && !t.warned && ymdDiffDays(t.start, shop.today) >= 5) {
          const seen = (await soldBetween(bid, shop.tz, t.start, shop.today, [t.product_id])).get(t.product_id)?.units ?? 0, line = toBeat(t), day = ymdDiffDays(t.start, shop.today)
          if (line !== null && fallingShort(line, seen, day) && await change(bid, t.id, ['running'], { warned: true })) {
            out.warned++
            void notifyOwner({ business_id: bid, subject_type: 'job', subject_id: t.id, reason: 'job_needs_input', title: `${t.now.name} is falling short`, body: `${seen} sold in ${day} days, and it needs ${line} in 14. You can stop it any time.`, url: '/dashboard/try-outs' })
          }
        }
      }
    } catch (e) { out.errors.push(`try-outs ${bid}: ${e instanceof Error ? e.message : String(e)}`) }
  }
  return out
}
export const beforeOf = (i: Item, peers: number): TryOut['before'] => ({ units: i.units, profit: profitOf({ units: i.units, revenue: i.revenue }, i.cost ?? 0, i.gst), peers })
