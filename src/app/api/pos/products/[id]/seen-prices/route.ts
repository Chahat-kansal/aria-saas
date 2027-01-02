export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
import { NextResponse } from 'next/server'
import { withBusinessContext, type BusinessContext } from '@/lib/api/with-error-capture'
import { OWNER_PHOTO } from '@/lib/aria/input/price-photo'
import { COST_SOURCE_LABEL, resolveCostFor } from '@/lib/inventory/resolve-cost'
import { resolveOutletId } from '@/lib/inventory/outlet-stock'
import { costFellFor, readReceipts } from '@/lib/pos/cost-fell-run'
import { marginOf } from '@/lib/pos/cost-fell'

interface Seen { who: string; where: string | null; price: number; at: string; url: string | null }
const page = (u: unknown): string | null => { try { const x = new URL(String(u)); return x.protocol === 'https:' ? x.href : null } catch { return null } }

/** M104e — other shops' prices that were found on a page that can be opened. An estimate, or a price with no page, is left out. */
async function _GET(_req: Request, { params }: { params: { id: string } }, { supabase, businessId }: BusinessContext) {
  const { data: p, error } = await supabase.from('pos_products').select('id, name, price').eq('id', params.id).eq('business_id', businessId).maybeSingle()
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  if (!p) return NextResponse.json({ error: 'Product not found' }, { status: 404 })
  const like = String(p.name).replace(/[\\%_]/g, c => '\\' + c)
  const [market, nearby, outlet] = await Promise.all([
    supabase.from('pos_market_price_cache').select('source_name, source_url, shelf_price, fetched_at').eq('business_id', businessId).eq('product_id', p.id).order('fetched_at', { ascending: false }).limit(20),
    supabase.from('competitor_price_cache').select('competitor_name, competitor_address, competitor_price_cents, confidence, found_url, searched_at, source').eq('business_id', businessId).ilike('product_name', like).order('searched_at', { ascending: false }).limit(40),
    resolveOutletId(supabase, businessId, null),
  ])
  const bad = market.error ?? nearby.error
  if (bad) return NextResponse.json({ error: bad.message }, { status: 500 })
  const all: Seen[] = []
  for (const m of market.data ?? []) { const url = page(m.source_url); if (url && Number(m.shelf_price) > 0 && m.fetched_at) all.push({ who: String(m.source_name ?? new URL(url).hostname), where: null, price: Number(m.shelf_price), at: String(m.fetched_at), url }) }
  // M104b — a price the owner saw and confirmed needs no page: the owner is the source, and it says so.
  for (const c of nearby.data ?? []) { const url = page(c.found_url); if ((url || c.source === OWNER_PHOTO) && c.confidence !== 'low' && Number(c.competitor_price_cents) > 0 && c.searched_at) all.push({ who: String(c.competitor_name ?? (url ? new URL(url).hostname : 'Another shop')), where: (c.competitor_address as string | null) ?? null, price: Number(c.competitor_price_cents) / 100, at: String(c.searched_at), url }) }
  // The newest from each shop.
  const seen = [...new Map(all.sort((a, b) => a.at.localeCompare(b.at)).map(s => [s.who + '|' + (s.where ?? ''), s])).values()].sort((a, b) => a.price - b.price)
  const price = Number(p.price) || 0, cost = await resolveCostFor(supabase, businessId, p.id, outlet), receipts = await readReceipts(supabase, businessId, p.id)
  return NextResponse.json({ price, cost: cost.cost, cost_from: cost.cost === null ? null : COST_SOURCE_LABEL[cost.source], margin: marginOf(price, cost.cost), seen, fell: await costFellFor(supabase, businessId, { id: p.id, price }, receipts.get(p.id)) })
}
export const GET = withBusinessContext('pos/products/[id]/seen-prices', _GET)
