/** M282 / MB8 — the reads behind answers.ts. Server only. */
import { supabaseAdmin } from '@/lib/supabase-admin'
import { dayAvailability } from '@/lib/booking/availability'
import { matchCatalogue, type PublicCatalogueItem } from '@/lib/aria/public-chat-guard'
import { allRows } from '@/lib/pos/read-all'
import { businessToday } from '@/lib/date-au'
import { formatAuTime } from '@/lib/trading-hours'
import { FRESH_DAYS, tableAnswer, type StockProof, type TableAnswer } from './answers'

/** Last counted and last sold for a few items. null for all of them when it cannot be read: the answer is then "ask the shop". */
export async function stockProof(businessId: string, ids: string[], now = new Date()): Promise<Map<string, StockProof | null>> {
  const some = [...new Set(ids)].slice(0, 12), since = new Date(now.getTime() - FRESH_DAYS * 864e5).toISOString()
  if (!some.length) return new Map()
  const [counts, ...sold] = await Promise.all([
    allRows(supabaseAdmin.from('pos_outlet_inventory').select('id, product_id, last_counted_at').eq('business_id', businessId).in('product_id', some).order('id')),
    ...some.map(id => supabaseAdmin.from('pos_sale_items').select('product_id, pos_sales!inner(created_at, status, business_id)').eq('product_id', id).eq('pos_sales.business_id', businessId).eq('pos_sales.status', 'completed').gte('pos_sales.created_at', since).order('created_at', { ascending: false }).limit(1)),
  ])
  const bad = counts.error ?? sold.find(s => s.error)?.error
  if (bad) { console.error('[stock proof] read failed:', bad.message); return new Map(some.map(id => [id, null])) }
  return new Map(some.map((id, i) => {
    let counted: string | null = null
    for (const c of (counts.data ?? []) as Array<{ product_id: string; last_counted_at: string | null }>) if (c.product_id === id && c.last_counted_at && (!counted || Date.parse(c.last_counted_at) > Date.parse(counted))) counted = c.last_counted_at
    return [id, { counted, sold: ((sold[i].data ?? []) as unknown as Array<{ pos_sales: { created_at: string } | null }>)[0]?.pos_sales?.created_at ?? null }]
  }))
}
/** For a chat: looks up only the items the message is about, and puts what it found on them. */
export async function proveStock(businessId: string, message: string, catalogue: PublicCatalogueItem[], tz?: string | null): Promise<void> {
  const about = matchCatalogue(message, catalogue).filter(i => i.id && i.stock !== null && !i.soldOut), proof = await stockProof(businessId, about.map(i => i.id!)).catch((e: Error) => { console.error('[stock proof]', e.message); return new Map<string, StockProof | null>() }) // a chat must still answer
  for (const i of about) { i.proof = proof.get(i.id!) ?? null; i.tz = tz ?? null }
}
export async function askTable(businessId: string, a: { date: string; time: string | null; party: number; serviceId?: string | null; what?: string }, at = new Date()): Promise<TableAnswer> {
  const d = await dayAvailability({ businessId, date: a.date, partySize: a.party, serviceId: a.serviceId ?? null, at })
  return tableAnswer(d.ok ? d : null, a)
}
/** For the shop's home page: a few times still free today for two. Empty when there are none, or it could not be read. */
export async function freeToday(businessId: string, tz: string | null, at = new Date()): Promise<string[]> {
  const d = await dayAvailability({ businessId, date: businessToday(tz, at), partySize: 2, at })
  return d.ok && d.hasTables ? d.times.filter(t => t.available).slice(0, 3).map(t => formatAuTime(t.time)) : []
}
