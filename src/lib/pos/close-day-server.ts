import type { SupabaseClient } from '@supabase/supabase-js'
import { addDaysYmd, businessToday } from '@/lib/date-au'
import { resolveBusinessTimezone } from '@/lib/aria/business-timezone'
import { venueDayStart } from '@/lib/inventory/venue-day'
import { allRows } from '@/lib/pos/read-all'
import { businessType, readFeatureChoices, tillServesFood } from '@/lib/industry/business-type'
import { WASTE_WHY, type Act, type DayNow } from '@/lib/pos/close-day'

type Row = Record<string, unknown>
const TO_COLLECT = ['pending', 'accepted', 'confirmed', 'preparing', 'ready']
const WAITING: Record<string, string> = { ready: 'ready', preparing: 'being made', accepted: 'accepted', confirmed: 'accepted', pending: 'not answered yet' }
/** One part that cannot be read leaves the others standing, and is null, never empty. */
const part = async <T>(name: string, read: () => Promise<T>): Promise<T | null> => { try { return await read() } catch (e) { console.error(`[close-day] ${name} not read:`, (e as Error).message); return null } }
const rows = (r: { data: unknown; error: { message: string } | null }): Row[] => { if (r.error) throw new Error(r.error.message); return (r.data ?? []) as Row[] }

export async function readDay(db: SupabaseClient, businessId: string): Promise<DayNow> {
  const tz = await resolveBusinessTimezone(businessId), today = businessToday(tz), tomorrow = addDaysYmd(today, 1), start = await venueDayStart(businessId), since = new Date(Date.now() - 60 * 86400_000).toISOString()
  const [tables, parked, orders, on, waste, temps, prep] = await Promise.all([
    part('tables', async () => { const { listBills } = await import('@/lib/pos/open-bills'); return (await listBills(businessId)).map(b => ({ id: b.id, label: b.label, left: Math.round((b.total - b.paid) * 100) / 100 })) }),
    part('parked', async () => rows(await allRows(db.from('pos_parked_sales').select('id, label, total, created_at').eq('business_id', businessId).order('id'))).map(p => ({ id: String(p.id), label: String(p.label || 'Parked bill'), total: Number(p.total) || 0 }))),
    part('orders', async () => rows(await allRows(db.from('pos_online_orders').select('id, order_number, customer_name, status').eq('business_id', businessId).in('status', TO_COLLECT).order('id'))).map(o => ({ id: String(o.id), label: `${o.order_number} ${o.customer_name}`.trim(), status: WAITING[String(o.status)] ?? String(o.status) }))),
    part('timesheets', async () => rows(await allRows(db.from('pos_timesheets').select('id, staff_name, clock_in').eq('business_id', businessId).is('clock_out', null).order('id'))).map(t => ({ id: String(t.id), name: String(t.staff_name), since: String(t.clock_in) }))),
    part('waste', async () => ({ count: rows(await allRows(db.from('pos_waste_log').select('id').eq('business_id', businessId).gte('recorded_at', start).order('id'))).length })),
    part('temperatures', async () => {
      const seen = new Map<string, { name: string; limit: number | null; today: boolean }>()
      for (const t of rows(await allRows(db.from('pos_temperature_logs').select('id, location, threshold_c, logged_at').eq('business_id', businessId).gte('logged_at', since).order('logged_at', { ascending: false }).order('id')))) { const name = String(t.location); if (!seen.has(name)) seen.set(name, { name, limit: t.threshold_c == null ? null : Number(t.threshold_c), today: String(t.logged_at) >= start }) }
      return { kept: seen.size > 0, places: [...seen.values()] }
    }),
    part('prep', async () => {
      const [plan, biz] = await Promise.all([db.from('pos_production_plans').select('product_id, product_name, planned_qty, plan_date').eq('business_id', businessId).eq('plan_date', tomorrow).order('product_name'), db.from('businesses').select('industry, industry_subtype, enterprise_policies').eq('id', businessId).maybeSingle()])
      if (biz.error) throw new Error(biz.error.message)
      const items = rows(plan).map(p => ({ product_id: String(p.product_id), name: String(p.product_name), qty: Number(p.planned_qty) || 0 }))
      return { kept: items.length > 0 || tillServesFood(businessType(biz.data?.industry, biz.data?.industry_subtype), readFeatureChoices(biz.data?.enterprise_policies)), items }
    }),
  ])
  return { at: new Date().toISOString(), today, tomorrow, tables, parked, orders, on, waste, temps, prep }
}

export interface ActBody { id?: string; product_id?: string; name?: string; qty?: number; why?: string; place?: string; reading?: number; limit?: number | null; date?: string }
/** Does the thing, through the code of the page it belongs to. A string = why it was not done. Done before = done. */
export async function runAct(db: SupabaseClient, o: { act: Act; ref: string; at: string; businessId: string; by: { id: string | null; name: string }; userId: string; body: ActBody }): Promise<string | null> {
  const b = o.body, send = async (handler: unknown, path: string, method: string, body: unknown, ctx: unknown = {}): Promise<{ status: number; error: string }> => {
    const r = await (handler as (r: Request, c: unknown) => Promise<Response>)(new Request('http://till.local' + path, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }), ctx)
    return { status: r.status, error: r.ok ? '' : String(((await r.json().catch(() => null)) as { error?: string } | null)?.error ?? 'It was not saved.') }
  }
  const down = (r: { status: number; error: string }) => { if (r.status >= 500 || r.status === 401) throw new Error(r.error); return r.error || null }
  if (o.act === 'closing_clock_out') {
    const { PATCH } = await import('@/app/api/pos/timesheets/route')
    const r = await send(PATCH, '/api/pos/timesheets', 'PATCH', { session_id: b.id, clock_out_at: o.at })
    return r.status === 404 ? null : down(r) // no open shift with this id: somebody clocked out in the meantime
  }
  if (o.act === 'closing_collected') {
    const { PATCH } = await import('@/app/api/pos/online-orders/[id]/route')
    const { data, error } = await db.from('pos_online_orders').select('status').eq('id', b.id ?? '').eq('business_id', o.businessId).maybeSingle()
    if (error) throw new Error(error.message)
    if (!data) return 'That order was not found.'
    if (!TO_COLLECT.includes(String(data.status))) return data.status === 'completed' ? null : `The order was already ${data.status}.`
    return down(await send(PATCH, '/api/pos/online-orders/' + b.id, 'PATCH', { status: 'completed' }, { params: { id: b.id } }))
  }
  if (o.act === 'closing_temp') {
    if (!b.place?.trim() || !Number.isFinite(b.reading)) return 'A place and a temperature are needed.'
    const { logTemp } = await import('@/lib/inventory/fresh')
    const r = await logTemp(db, o.businessId, null, b.place, b.reading!, b.limit ?? null, o.by.id ?? o.userId, o.by.name, { id: o.ref, at: o.at })
    if (!r.ok) throw new Error('The temperature was not saved.')
    return null
  }
  const { data: item, error } = await db.from('pos_products').select('id, name').eq('id', b.product_id ?? '').eq('business_id', o.businessId).maybeSingle()
  if (error) throw new Error(error.message)
  if (!item) return 'That item was not found.'
  if (!(Number(b.qty) > 0)) return 'How many?'
  if (o.act === 'closing_waste') {
    const { logWaste } = await import('@/lib/inventory/waste')
    const r = await logWaste(db, { businessId: o.businessId, productId: String(item.id), productName: String(item.name), quantity: Number(b.qty), reason: b.why && b.why in WASTE_WHY ? b.why : 'other', staffId: null, staffName: o.by.name, id: o.ref, at: o.at })
    if (!r.waste_id) throw new Error('The waste was not saved.')
    return null
  }
  const { POST } = await import('@/app/api/pos/production-plan/route')
  return down(await send(POST, '/api/pos/production-plan', 'POST', { plan_date: /^\d{4}-\d\d-\d\d$/.test(b.date ?? '') ? b.date : addDaysYmd(businessToday(await resolveBusinessTimezone(o.businessId), new Date(o.at)), 1), product_id: item.id, product_name: item.name, planned_qty: Number(b.qty) }))
}
