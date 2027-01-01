/**
 * MS-WATCH (M96) — what is going through the till, one plain line each: "Maya took $84.00, table 4". Read when the owner opens it. A push goes only if the owner has
 * turned it on, only from the amount they set, never in their quiet hours, and at most one buzz every five minutes however many sales there were. Server only.
 */
import { supabaseAdmin } from '@/lib/supabase-admin'
import { loadDoc, mutateDoc } from '@/lib/inbox/store'
import { salesToday } from '@/lib/money/trading-day'
import { allRows, allRowsFor } from '@/lib/pos/read-all'
import { tableName } from '@/lib/pos/open-bills'
import { pushToDevices } from '@/lib/push/notifyOwner'
import { resolveBusinessTimezone } from '@/lib/aria/business-timezone'
import { toAESTWallClock } from '@/lib/date-au'
import { dollars } from '@/lib/money/made'

export interface LiveSettings { on: boolean; /** Only sales of this many dollars or more. */ min: number; /** 'HH:MM' in the shop's time. The same twice = no quiet hours. */ quiet_from: string; quiet_to: string; /** Whose phone. */ user_id: string | null; /** Told up to here. */ told: string | null }
const HM = /^([01]\d|2[0-3]):[0-5]\d$/
export const normaliseLive = (raw: unknown): LiveSettings => {
  const r = (raw ?? {}) as Partial<LiveSettings>, min = Number(r.min)
  return { on: r.on === true, min: r.min != null && Number.isFinite(min) && min >= 0 ? Math.min(min, 100_000) : 50, quiet_from: HM.test(String(r.quiet_from)) ? r.quiet_from! : '21:00', quiet_to: HM.test(String(r.quiet_to)) ? r.quiet_to! : '07:00', user_id: typeof r.user_id === 'string' ? r.user_id : null, told: typeof r.told === 'string' ? r.told : null }
}
export const loadLive = async (bid: string) => normaliseLive((await loadDoc(bid, 'live_sales')).config)
export async function saveLive(bid: string, userId: string, c: Pick<LiveSettings, 'on' | 'min' | 'quiet_from' | 'quiet_to'>, now = new Date()): Promise<LiveSettings> {
  return (await mutateDoc<LiveSettings>(bid, 'live_sales', normaliseLive, d => ({ doc: normaliseLive({ ...c, user_id: userId, told: d.on && c.on ? d.told : now.toISOString() }) }))).doc // turned on now = told from now, not about this morning
}
export function isQuiet(s: Pick<LiveSettings, 'quiet_from' | 'quiet_to'>, hm: string): boolean {
  return s.quiet_from === s.quiet_to ? false : s.quiet_from < s.quiet_to ? hm >= s.quiet_from && hm < s.quiet_to : hm >= s.quiet_from || hm < s.quiet_to
}

interface SaleRow { id: string; created_at: string; status: string; served_by: string | null; total_amount: number | string | null; table_id: string | null; order_type: string | null; source: string | null }
export interface LiveItem { id: string; at: string; text: string; back: boolean; amount: number }
const NOT_NAMES = /^(unknown|owner@|.+@.+)$/i
export function liveText(s: Pick<SaleRow, 'status' | 'served_by' | 'total_amount'>, where: string | null, online: string | null): string {
  const amount = dollars(Math.abs(Number(s.total_amount) || 0)), named = s.served_by?.trim(), by = named && !NOT_NAMES.test(named) ? named : null, place = where ? `, ${/^\d+$/.test(where) ? 'table ' + where : where.replace(/^T(?=able\b)/, 't')}` : ''
  if (s.status === 'refunded') return by ? `${by} gave back ${amount}` : `${amount} was given back`
  if (online !== null) return `Online order${online ? ' ' + online : ''}, ${amount}`
  return by ? `${by} took ${amount}${place}` : `${amount} was taken${place}. The sale does not say by whom`
}
async function items(rows: SaleRow[], bid: string): Promise<LiveItem[]> {
  const tables = [...new Set(rows.map(r => r.table_id).filter((t): t is string => !!t))], ids = rows.map(r => r.id)
  const [t, o] = await Promise.all([
    tables.length ? allRowsFor(tables, some => supabaseAdmin.from('pos_tables').select('id, name, table_number, display_name').eq('business_id', bid).in('id', some).order('id')) : { data: [], error: null },
    ids.length ? allRowsFor(ids, some => supabaseAdmin.from('pos_online_orders').select('id, sale_id, order_number').eq('business_id', bid).in('sale_id', some).order('id')) : { data: [], error: null },
  ])
  // A name that cannot be read is left off; the sale itself is still true.
  if (t.error) console.error('[live-sales] tables not read:', t.error.message)
  if (o.error) console.error('[live-sales] online orders not read:', o.error.message)
  const where = new Map(((t.data ?? []) as Array<{ id: string; name: string | null; table_number: string | null; display_name: string | null }>).map(x => [x.id, tableName(x)])), online = new Map(((o.data ?? []) as Array<{ sale_id: string; order_number: string | null }>).map(x => [x.sale_id, x.order_number ?? '']))
  return rows.map(r => ({ id: r.id, at: r.created_at, text: liveText(r, r.table_id ? where.get(r.table_id) ?? null : null, online.get(r.id) ?? null), back: r.status === 'refunded', amount: Math.abs(Number(r.total_amount) || 0) }))
}
const SHOWN = 60, COLS = 'id, created_at, status, served_by, total_amount, table_id, order_type, source'
/** The newest of today's, and the day's own total from the same place every other screen gets it. */
export async function liveToday(bid: string, now = new Date()): Promise<{ items: LiveItem[]; revenue: number; sales: number; more: boolean }> {
  const day = await salesToday(bid, now)
  const { data, error } = await supabaseAdmin.from('pos_sales').select(COLS).eq('business_id', bid).in('status', ['completed', 'refunded']).not('is_training', 'is', true).gte('created_at', day.start).order('created_at', { ascending: false }).limit(61) // one more than is shown, to know if there are more
  if (error) throw new Error('sales not read: ' + error.message)
  const rows = (data ?? []) as SaleRow[]
  return { items: await items(rows.slice(0, SHOWN), bid), revenue: day.revenue, sales: day.transaction_count, more: rows.length > SHOWN }
}

export type Told = 'sent' | 'quiet' | 'none' | 'no_phone' | 'off'
/** One shop. The stretch of time is claimed before anything is sent, so two runs at once, or a run again, never tell the same sale twice. */
export async function tellOne(bid: string, slug: string, now = new Date()): Promise<Told> {
  const { result: claim } = await mutateDoc<LiveSettings, { from: string; s: LiveSettings } | null>(bid, 'live_sales', normaliseLive, d => d.on && d.user_id ? { doc: { ...d, told: now.toISOString() }, result: { from: d.told ?? now.toISOString(), s: d } } : { doc: d, result: null })
  if (!claim) return 'off'
  const { s } = claim, hm = toAESTWallClock(now.toISOString(), await resolveBusinessTimezone(bid)).toISOString().slice(11, 16)
  if (isQuiet(s, hm)) return 'quiet' // not kept for the morning: they are all in the list
  const from = new Date(Math.max(Date.parse(claim.from), now.getTime() - 20 * 60_000)).toISOString()
  const { data, error } = await allRows(supabaseAdmin.from('pos_sales').select(COLS).eq('business_id', bid).eq('status', 'completed').not('is_training', 'is', true).gte('total_amount', Math.max(s.min, 0.01)).gt('created_at', from).lte('created_at', now.toISOString()).order('created_at', { ascending: false }).order('id'))
  if (error) throw new Error('sales not read: ' + error.message)
  const rows = (data ?? []) as SaleRow[]; if (!rows.length) return 'none'
  const list = await items(rows, bid), title = list.length === 1 ? list[0].text : `${list.length} sales${s.min > 0 ? ` of ${dollars(s.min)} or more` : ''}`
  const r = await pushToDevices(bid, { title, body: list.length === 1 ? 'Tap to see today’s sales.' : list.slice(0, 3).map(i => i.text).join('. ') + (list.length > 3 ? '…' : '.'), url: `/owner/${slug}/live`, tag: 'live-sales' }, s.user_id!)
  return r.status === 'sent' ? 'sent' : 'no_phone'
}
export async function tellAll(now = new Date()): Promise<{ shops: number; sent: number; failed: number }> {
  const { data, error } = await allRows(supabaseAdmin.from('agent_settings').select('business_id').eq('agent_type', 'live_sales').contains('config', { on: true }).order('business_id'))
  if (error) throw new Error('live sales settings not read: ' + error.message)
  const out = { shops: 0, sent: 0, failed: 0 }
  for (const { business_id: bid } of (data ?? []) as Array<{ business_id: string }>) {
    out.shops++
    try {
      const { data: b, error: e } = await supabaseAdmin.from('businesses').select('slug, user_id, is_active').eq('id', bid).maybeSingle()
      if (e) throw new Error(e.message)
      // Only the owner's own phone. A shop that changed hands is told nothing until its new owner turns it on.
      if (!b || b.is_active === false || (await loadLive(bid)).user_id !== b.user_id) continue
      if (await tellOne(bid, String(b.slug ?? ''), now) === 'sent') out.sent++
    } catch (e) { out.failed++; console.error('[live-sales]', bid, (e as Error).message) }
  }
  return out
}
